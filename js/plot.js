/**
 * Plot Planner Logic
 * Handles persistence with Supabase, collapsible session views, and AI hooks.
 */

import { supabaseClient as supabase } from '../supabaseClient.js';

let plotData = {
    campaignTitle: "",
    arcs: [],
    sessions: [],
    hooks: [],
    nextSessionOutline: ""
};

let currentUserId = null;
let currentCampaignId = null;

// --- Initialization ---
document.addEventListener('DOMContentLoaded', async () => {
    // Expose functions to window immediately so HTML elements can access them
    exposeGlobalFunctions();
    await loadData();
    renderAll();
});

// Expose functions to global scope for inline onclick handlers
function exposeGlobalFunctions() {
    window.toggleAccordion = toggleAccordion;
    window.toggleSessionNotes = toggleSessionNotes;
    window.openModal = openModal;
    window.closeModal = closeModal;
    window.saveCampaignTitle = saveCampaignTitle;
    window.saveEntry = saveEntry;
    window.deleteEntry = deleteEntry;
    window.editEntry = editEntry;
    window.openSessionModal = openSessionModal;
    window.generateAIXP = generateAIXP;
    window.openOutlineModal = openOutlineModal;
    window.saveNextSessionOutline = saveNextSessionOutline;
}

async function loadData() {
    try {
        const { data: { user }, error: userError } = await supabase.auth.getUser();
        if (userError) throw userError;
        if (!user) {
            console.warn('No user logged in');
            return;
        }
        currentUserId = user.id;

        // 1. Retrieve the active campaign ID stored by index.html when you switched campaigns
        currentCampaignId = sessionStorage.getItem('active_campaign_id');

        let query = supabase.from('campaigns').select('*').eq('user_id', currentUserId);

        // 2. If a specific campaign is active, load it directly by ID. Otherwise, fall back to the most recent.
        if (currentCampaignId) {
            query = query.eq('id', currentCampaignId);
        } else {
            query = query.order('created_at', { ascending: false }).limit(1);
        }

        const { data: campaigns, error: campaignError } = await query;

        if (campaignError) throw campaignError;

        if (campaigns && campaigns.length > 0) {
            const campaign = campaigns[0];
            currentCampaignId = campaign.id;
            
            // Keep sessionStorage synced up if it wasn't set yet
            sessionStorage.setItem('active_campaign_id', currentCampaignId);
            
            plotData = {
                campaignTitle: campaign.campaign_title || "",
                arcs: campaign.story_arcs || [],
                sessions: campaign.session_notes || [],
                hooks: campaign.hooks || [],
                nextSessionOutline: campaign.unresolved_threads || ""
            };
            
            const titleInput = document.getElementById('campaign_title');
            if (titleInput) titleInput.value = plotData.campaignTitle || "";
        } else {
            await createNewCampaign();
        }
    } catch (error) {
        console.error('Error loading data:', error);
        alert('Failed to load campaign data. Please refresh and try again.');
    }
}

async function createNewCampaign() {
    try {
        const newCampaign = {
            user_id: currentUserId,
            campaign_title: "New Campaign",
            story_arcs: [],
            session_notes: [],
            hooks: [],
            unresolved_threads: ""
        };

        const { data, error } = await supabase
            .from('campaigns')
            .insert([newCampaign])
            .select()
            .single();

        if (error) throw error;

        currentCampaignId = data.id;
        sessionStorage.setItem('active_campaign_id', currentCampaignId);

        plotData = {
            campaignTitle: "New Campaign",
            arcs: [],
            sessions: [],
            hooks: [],
            nextSessionOutline: ""
        };
        const titleInput = document.getElementById('campaign_title');
        if (titleInput) titleInput.value = "New Campaign";
    } catch (error) {
        console.error('Error creating campaign:', error);
        alert('Failed to create new campaign. Please refresh and try again.');
    }
}

async function saveData() {
    if (!currentCampaignId) {
        console.error('No campaign ID to save to');
        return;
    }

    try {
        const { error } = await supabase
            .from('campaigns')
            .update({
                campaign_title: plotData.campaignTitle,
                story_arcs: plotData.arcs,
                session_notes: plotData.sessions,
                hooks: plotData.hooks,
                unresolved_threads: plotData.nextSessionOutline,
                updated_at: new Date().toISOString()
            })
            .eq('id', currentCampaignId); // Target strictly the current campaign world

        if (error) throw error;
        
        renderAll();
    } catch (error) {
        console.error('Error saving data:', error);
        alert('Failed to save campaign data. Please check your connection and try again.');
    }
}

// --- UI Interaction ---
function toggleAccordion(element) {
    element.classList.toggle('active');
    const content = element.nextElementSibling;
    const arrow = element.querySelector('span');
    if (content) {
        content.classList.toggle('active');
        if (arrow) arrow.textContent = content.classList.contains('active') ? '▲' : '▼';
    }
}

function toggleSessionNotes(e, element) {
    if(e.target.classList.contains('btn-edit') || e.target.classList.contains('btn-delete')) return;
    
    const body = element.nextElementSibling;
    if (body) body.classList.toggle('active');
}

function openModal(id) {
    const modal = document.getElementById(id);
    if (modal) modal.classList.add('active');
    clearModalInputs(id);
}

function closeModal(id) {
    const modal = document.getElementById(id);
    if (modal) modal.classList.remove('active');
}

function clearModalInputs(modalId) {
    const inputs = document.querySelectorAll(`#${modalId} input, #${modalId} textarea`);
    inputs.forEach(input => input.value = '');
}

// --- Campaign Logic ---
async function saveCampaignTitle() {
    const titleInput = document.getElementById('campaign_title');
    if (!titleInput) return;
    plotData.campaignTitle = titleInput.value;
    await saveData();
    const btn = document.querySelector('.campaign-input-group .btn-add');
    if (btn) {
        const originalText = btn.innerText;
        btn.innerText = "SAVED!";
        setTimeout(() => btn.innerText = originalText, 1500);
    }
}

async function openOutlineModal() {
    const inputEl = document.getElementById('outline_text_input');
    if (inputEl) inputEl.value = plotData.nextSessionOutline || "";
    openModal('outlineModal');
}

async function saveNextSessionOutline() {
    const inputEl = document.getElementById('outline_text_input');
    if (!inputEl) return;
    plotData.nextSessionOutline = inputEl.value;
    closeModal('outlineModal');
    await saveData();
}

// --- CRUD Operations ---
async function saveEntry(category) {
    let entryId, newEntry;
    
    if (category === 'arcs') {
        const title = document.getElementById('arc_title').value;
        if (!title) return alert("Title is required.");
        entryId = document.getElementById('arc_id').value;
        newEntry = {
            id: entryId ? parseInt(entryId) : Date.now(),
            title: title,
            desc: document.getElementById('arc_desc').value
        };
        closeModal('arcModal');
    } 
    else if (category === 'sessions') {
        const title = document.getElementById('session_title').value;
        if (!title) return alert("Session Title is required.");
        entryId = document.getElementById('session_id').value;
        newEntry = {
            id: entryId ? parseInt(entryId) : Date.now(),
            num: document.getElementById('session_num').value || '?',
            title: title,
            notes: document.getElementById('session_notes').value,
            xp: document.getElementById('session_xp').value
        };
        closeModal('sessionModal');
    }
    else if (category === 'hooks') {
        const text = document.getElementById('hook_text').value;
        if (!text) return alert("Hook description is required.");
        entryId = document.getElementById('hook_id').value;
        newEntry = {
            id: entryId ? parseInt(entryId) : Date.now(),
            text: text
        };
        closeModal('hookModal');
    }

    if (entryId) {
        const index = plotData[category].findIndex(item => item.id === parseInt(entryId));
        if (index > -1) plotData[category][index] = newEntry;
    } else {
        plotData[category].push(newEntry);
    }
    
    await saveData();
}

async function deleteEntry(category, id) {
    if(confirm("Are you sure you want to delete this?")) {
        plotData[category] = plotData[category].filter(entry => entry.id !== id);
        await saveData();
    }
}

function editEntry(category, id) {
    const entry = plotData[category].find(e => e.id === id);
    if (!entry) return;

    if (category === 'arcs') {
        document.getElementById('arc_id').value = entry.id;
        document.getElementById('arc_title').value = entry.title;
        document.getElementById('arc_desc').value = entry.desc;
        document.getElementById('arcModal').classList.add('active');
    } else if (category === 'sessions') {
        document.getElementById('session_id').value = entry.id;
        document.getElementById('session_num').value = entry.num;
        document.getElementById('session_title').value = entry.title;
        document.getElementById('session_notes').value = entry.notes;
        document.getElementById('session_xp').value = entry.xp || '';
        document.getElementById('sessionModal').classList.add('active');
    } else if (category === 'hooks') {
        document.getElementById('hook_id').value = entry.id;
        document.getElementById('hook_text').value = entry.text;
        document.getElementById('hookModal').classList.add('active');
    }
}

function openSessionModal() {
    openModal('sessionModal');
    const nextNum = plotData.sessions.length + 1;
    document.getElementById('session_num').value = nextNum;
}

// --- AI Integration ---
async function generateAIXP() {
    const notes = document.getElementById('session_notes').value;
    if (!notes) {
        alert("Please enter some session notes first!");
        return;
    }

    const btn = document.querySelector('.btn-ai');
    if (btn) {
        btn.innerText = "⏳ Generating XP...";
        btn.disabled = true;
    }

    try {
        const { data, error } = await supabase.functions.invoke('ai-proxy', {
            body: { action: 'generate-xp', notes: notes }
        });

        if (error) {
            let detailedMsg = error.message;
            if (error.context && typeof error.context.json === 'function') {
                try {
                    const errBody = await error.context.json();
                    detailedMsg = errBody.error || JSON.stringify(errBody);
                } catch (e) {}
            }
            throw new Error(detailedMsg);
        }

        document.getElementById('session_xp').value = data.result;
    } catch (err) {
        console.error("AI Generation Error Details:", err);
        alert("Error generating XP: " + err.message);
    } finally {
        if (btn) {
            btn.innerText = "✨ Generate XP via AI";
            btn.disabled = false;
        }
    }
}

// --- Render Logic ---
function renderAll() {
    const arcsContainer = document.getElementById('list_arcs');
    if (arcsContainer) {
        arcsContainer.innerHTML = plotData.arcs.map(arc => `
            <div class="plot-card">
                <div class="action-btns">
                    <span class="btn-edit" onclick="editEntry('arcs', ${arc.id})">✎</span>
                    <span class="btn-delete" onclick="deleteEntry('arcs', ${arc.id})">✕</span>
                </div>
                <h4>${arc.title}</h4>
                <p>${arc.desc}</p>
            </div>
        `).join('');
    }

    const sessionsContainer = document.getElementById('list_sessions');
    if (sessionsContainer) {
        const sortedSessions = [...plotData.sessions].sort((a, b) => parseInt(a.num) - parseInt(b.num));
        sessionsContainer.innerHTML = sortedSessions.map(session => {
            const formattedNotes = session.notes 
                ? session.notes.split('\n').map(line => `<p style="text-indent: 1.5em; margin: 0 0 4px 0;">${line || '&nbsp;'}</p>`).join('') 
                : '<p style="font-style: italic; color: #666;">No notes recorded for this session.</p>';

            return `
                <div class="session-card">
                    <div class="session-header" onclick="toggleSessionNotes(event, this)">
                        <span class="session-num">Session ${session.num}:</span>
                        <span class="session-title">${session.title}</span>
                        <div class="action-btns">
                            <span class="btn-edit" onclick="editEntry('sessions', ${session.id})">✎</span>
                            <span class="btn-delete" onclick="deleteEntry('sessions', ${session.id})">✕</span>
                        </div>
                    </div>
                    <div class="session-body">
                        ${formattedNotes}
                        ${session.xp ? `<p style="margin-top: 8px;"><span class="session-xp">Awarded: ${session.xp}</span></p>` : ''}
                    </div>
                </div>
            `;
        }).join('');
    }

    const hooksContainer = document.getElementById('list_hooks');
    if (hooksContainer) {
        hooksContainer.innerHTML = plotData.hooks.map(hook => `
            <div class="plot-card" style="padding-right: 60px;">
                <div class="action-btns">
                    <span class="btn-edit" onclick="editEntry('hooks', ${hook.id})">✎</span>
                    <span class="btn-delete" onclick="deleteEntry('hooks', ${hook.id})">✕</span>
                </div>
                <p>• ${hook.text}</p>
            </div>
        `).join('');
    }

    const outlineContainer = document.getElementById('list_outline');
    if (outlineContainer) {
        const text = plotData.nextSessionOutline;
        if (text && text.trim() !== "") {
            outlineContainer.innerHTML = `
                <div class="plot-card" style="padding-right: 60px;">
                    <div class="action-btns">
                        <span class="btn-edit" onclick="openOutlineModal()">✎</span>
                    </div>
                    <p>${text}</p>
                </div>
            `;
        } else {
            outlineContainer.innerHTML = `<em style="color: #666; font-style: italic;">No outline drafted yet. Click "+ Edit Outline" above to start brainstorming!</em>`;
        }
    }
}