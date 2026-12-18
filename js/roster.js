/**
 * Guild Roster Logic (Supabase Version)
 */
import { supabaseClient as supabase } from '../supabaseClient.js';

const INTERNAL_RANKS = [
    { id: "F", level: 1, display: "F" }, { id: "E", level: 4, display: "E" },
    { id: "D", level: 7, display: "D" }, { id: "C", level: 10, display: "C" },
    { id: "B", level: 13, display: "B" }, { id: "A", level: 16, display: "A" },
    { id: "S", level: 19, display: "S" }, { id: "SS", level: 20, display: "SS" }
];

let roster = [];
let selectedId = null;
let partyMembers = [];
let activeCampaignId = null; // Track active campaign context

async function loadRoster() {
    try {
        activeCampaignId = sessionStorage.getItem('active_campaign_id');
        if (!activeCampaignId) {
            console.warn('No active campaign selected.');
            roster = [];
            partyMembers = [];
            render();
            return;
        }

        // Load roster scoped to the active campaign ID
        let rosterQuery = supabase.from('roster').select('*');
        if (activeCampaignId) {
            rosterQuery = rosterQuery.eq('campaign_id', activeCampaignId);
        }
        const { data: rosterData, error: rosterError } = await rosterQuery;
        
        if (rosterError) throw rosterError;
        
        // Load party data to get character details scoped to active campaign
        let partyQuery = supabase.from('party').select('id, character_name, class, current_xp, level, campaign_id');
        if (activeCampaignId) {
            partyQuery = partyQuery.eq('campaign_id', activeCampaignId);
        }
        const { data: partyData, error: partyError } = await partyQuery;
        
        if (partyError) throw partyError;
        
        // Store party members for the import dropdown
        partyMembers = partyData || [];
        
        // Merge roster with party data
        roster = (rosterData || []).map(rosterItem => {
            const partyMatch = partyMembers.find(p => String(p.id) === String(rosterItem.party_id));
            return {
                ...rosterItem,
                party: partyMatch || null,
                // Derive name and class from party data if linked
                name: partyMatch ? partyMatch.character_name : `Adventurer ${rosterItem.id}`,
                cls: partyMatch ? partyMatch.class : 'Unknown',
                level: partyMatch ? partyMatch.level : 1,
                xp: partyMatch ? partyMatch.current_xp : 0
            };
        });
        
        console.log("Roster loaded:", roster);
        console.log("Party members loaded:", partyMembers);
        render();
    } catch (error) {
        console.error("Error loading roster:", error);
    }
}

function calculateLevel(xp) { 
    const XP_THRESHOLDS = [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000];
    for (let i = XP_THRESHOLDS.length - 1; i >= 0; i--) { if (xp >= XP_THRESHOLDS[i]) return i + 1; }
    return 1;
}

function getSyncedLevel(adv) {
    if (adv.party && adv.party.current_xp !== undefined) {
        return calculateLevel(parseInt(adv.party.current_xp) || 0);
    }
    return adv.level || 1;
}

window.goBack = function() {
    selectedId = null;
    window.render();
};

window.handlePartyImport = function() {
    const select = document.getElementById('import-party');
    const selectedPartyId = select.value;
    
    if (!selectedPartyId) {
        // Clear form
        document.getElementById('adv-name').value = '';
        document.getElementById('adv-class').value = '';
        document.getElementById('adv-level').value = '1';
        document.getElementById('adv-party-id').value = '';
        return;
    }
    
    const partyMember = partyMembers.find(p => String(p.id) === String(selectedPartyId));
    if (partyMember) {
        document.getElementById('adv-name').value = partyMember.character_name || '';
        document.getElementById('adv-class').value = partyMember.class || '';
        document.getElementById('adv-level').value = partyMember.level || 1;
        document.getElementById('adv-party-id').value = partyMember.id;
    }
};

window.pushExamToQuestBoard = async function(id, rankName) {
    activeCampaignId = sessionStorage.getItem('active_campaign_id');
    let adv = roster.find(r => r.id === id);
    const { error } = await supabase.from('quests').insert([{
        campaign_id: activeCampaignId || null,
        title: `Promotion Exam: Rank ${rankName}`,
        template_type: 'Promotion Exam',
        description: `Evaluation required for ${adv.name} to advance to Rank ${rankName}.`,
        status: 'available',
        rewards: JSON.stringify({}),
        assigned_roster_ids: [id]
    }]);
    if (!error) alert(`Promotion Exam pushed to Quest Board.`);
};

window.passRankExam = async function(id) {
    let adv = roster.find(r => r.id === id);
    const currentRankIdx = INTERNAL_RANKS.findIndex(r => r.display === adv.guild_rank);
    if (currentRankIdx !== -1 && currentRankIdx < INTERNAL_RANKS.length - 1) {
        const nextRank = INTERNAL_RANKS[currentRankIdx + 1].display;
        const { error } = await supabase
            .from('roster')
            .update({ guild_rank: nextRank })
            .eq('id', id);
        if (!error) await loadRoster();
    }
};

window.render = async function() {
    const appRoot = document.getElementById('app-root');
    if (!appRoot) return;

    if (selectedId) {
        appRoot.innerHTML = await renderDetailView();
    } else {
        appRoot.innerHTML = renderListView();
        
        // Use a delegate listener on the container
        const grid = document.getElementById('roster-grid-container');
        if (grid) {
            grid.addEventListener('click', (e) => {
			const card = e.target.closest('.roster-card');
			if (card) {
			// Cast to Number to match your database IDs
			selectedId = Number(card.getAttribute('data-id')); 
			window.render();
			}
		});
        }
    }
};

function renderBadge(rank, sizeClass) {
    const c = { 
        "F": {bg:"#e6e6e6", border:"#999", text:"#555"}, 
        "E": {bg:"#e8f0e8", border:"#8fbc8f", text:"#2d3b2d"}, 
        "D": {bg:"#e6f2f8", border:"#87ceeb", text:"#1a4a5e"}, 
        "C": {bg:"#f8e6e6", border:"#cd5c5c", text:"#8b0000"}, 
        "B": {bg:"#f0e6f2", border:"#b39eb5", text:"#4a3b52"}, 
        "A": {bg:"#fdf8e6", border:"#daa520", text:"#855700"}, 
        "S": {bg:"#ffebe6", border:"#ff4500", text:"#8b0000"}, 
        "SS":{bg:"#222", border:"#000", text:"#ffd700"} 
    }[rank] || {bg:"#eee", border:"#ccc", text:"#000"};
    return `<div class="rank-badge ${sizeClass}" style="background-color:${c.bg}; border-color:${c.border}; color:${c.text};">${rank}</div>`;
}

async function renderDetailView() {
    let adv = roster.find(r => r.id === selectedId);
    if (!adv) return '<p>Adventurer not found.</p>';
    
    let level = getSyncedLevel(adv);
    let xp = adv.party ? parseInt(adv.party.current_xp) : 0;
    
    // 1. Define your specific promotion requirements
    const PROMO_THRESHOLDS = {
        "F": 2700, "E": 23000, "D": 64000, "C": 120000, "B": 195000, "A": 305000, "S": 355000
    };

    // 2. Calculate progress toward the NEXT rank
    const currentRank = adv.guild_rank || 'F';
    const targetXP = PROMO_THRESHOLDS[currentRank] || 355000;
    
    // Progress = (current XP / target XP) * 100
    let progress = Math.max(0, Math.min(100, (xp / targetXP) * 100));
    let barColor = progress > 50 ? '#228b22' : '#b89855';

    const currentRankIdx = INTERNAL_RANKS.findIndex(r => r.display === adv.guild_rank);
    const nextRankObj = INTERNAL_RANKS[currentRankIdx + 1];

    return `
        <div class="roster-header">
            <button onclick="window.goBack()">← Back</button>
            <button onclick="window.removeAdventurer('${adv.id}')">Delete</button>
        </div>
        
        <div style="text-align: center; padding: 20px;">
            ${renderBadge(adv.guild_rank || 'F', 'badge-xl')}
            <h2 style="margin: 10px 0 0 0;">${adv.name}</h2>
            <div style="color: #555;">${adv.cls || 'Unknown'} · Level ${level}</div>
        </div>

        <div style="margin-top: 20px;">
            <div style="margin-bottom: 5px; font-weight: bold;">
                Promotion to Rank ${nextRankObj ? nextRankObj.display : 'Max'}
            </div>
            <div class="progress-bg">
                <div class="progress-fill" style="width: ${progress}%; background-color: ${barColor};"></div>
            </div>
            <div style="font-size: 0.8rem; color: #887855; margin-top: 5px;">
                Current XP: ${xp} / Target: ${targetXP}
            </div>
        </div>
    `;
}

function renderListView() {
    let html = `<div class="roster-header"><h1>Roster</h1><button class="btn" onclick="window.openCreateModal()">+ Register</button></div>
                <div class="roster-grid" id="roster-grid-container">`;
    
    if (roster.length === 0) {
        html += `<p>No adventurers registered yet.</p>`;
    } else {
        roster.forEach(adv => {
            html += `<div class="roster-card" data-id="${adv.id}">
                ${renderBadge(adv.guild_rank || 'F', 'badge-md')}
                <h3>${adv.name}</h3>
                <div>Rank ${adv.guild_rank || 'F'} • Lv. ${getSyncedLevel(adv)}</div>
            </div>`;
        });
    }
    return html + `</div>`;
}

window.removeAdventurer = async function(id) {
    if (confirm("Delete this adventurer?")) {
        const { error } = await supabase
            .from('roster')
            .delete()
            .eq('id', id);
        if (error) {
            console.error('Error deleting:', error);
            alert('Failed to delete adventurer.');
            return;
        }
        selectedId = null;
        await loadRoster();
    }
};

// --- Modal Functions ---
window.openCreateModal = function() {
    activeCampaignId = sessionStorage.getItem('active_campaign_id');
    if (!activeCampaignId) {
        alert("Please select or load a campaign from the home page first!");
        return;
    }

    const modal = document.getElementById('createModal');
    if (modal) {
        // Populate the party dropdown
        populatePartyDropdown();
        modal.classList.add('active');
        modal.style.display = 'flex';
        // Reset form
        document.getElementById('adv-name').value = '';
        document.getElementById('adv-class').value = '';
        document.getElementById('adv-level').value = '1';
        document.getElementById('adv-party-id').value = '';
        document.getElementById('import-party').value = '';
    } else {
        console.error("Could not find modal element with ID 'createModal'");
    }
};

window.closeCreateModal = function() {
    const modal = document.getElementById('createModal');
    if (modal) {
        modal.classList.remove('active');
        modal.style.display = 'none';
    }
};

function populatePartyDropdown() {
    const select = document.getElementById('import-party');
    if (!select) return;
    
    // Clear existing options (keep the first default option)
    select.innerHTML = '<option value="">— Select Party Member —</option>';
    
    if (partyMembers.length === 0) {
        select.innerHTML += '<option value="" disabled>No party members found</option>';
        return;
    }
    
    partyMembers.forEach(member => {
        const option = document.createElement('option');
        option.value = member.id;
        option.textContent = `${member.character_name || 'Unnamed'} (${member.class || 'Unknown'})`;
        select.appendChild(option);
    });
}

// --- Save New Adventurer ---
window.saveNewAdventurer = async function() {
    activeCampaignId = sessionStorage.getItem('active_campaign_id');
    if (!activeCampaignId) {
        alert("Please select or load a campaign from the home page first!");
        return;
    }

    const name = document.getElementById('adv-name').value.trim();
    const cls = document.getElementById('adv-class').value;
    const level = parseInt(document.getElementById('adv-level').value) || 1;
    const partyId = document.getElementById('adv-party-id').value;
    
    if (!name) {
        alert('Please enter a name for the adventurer.');
        return;
    }
    
    if (!cls) {
        alert('Please select a class.');
        return;
    }
    
    try {
        const newRosterEntry = {
            campaign_id: activeCampaignId, // Scope new entry to active campaign
            name: name,
            cls: cls,
            level: level,
            party_id: partyId || null,
            guild_rank: 'F',
            gold_earned: 0,
            items_earned: '',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
        };
        
        console.log('Saving roster entry:', newRosterEntry);
        
        const { data, error } = await supabase
            .from('roster')
            .insert([newRosterEntry])
            .select();
        
        if (error) {
            console.error('Supabase error:', error);
            throw error;
        }
        
        alert(`Adventurer ${name} registered successfully!`);
        closeCreateModal();
        await loadRoster();
    } catch (error) {
        console.error('Error saving adventurer:', error);
        alert('Failed to save adventurer. Please try again.');
    }
};

// Close modal when clicking outside
document.addEventListener('click', function(event) {
    const modal = document.getElementById('createModal');
    if (event.target === modal) {
        closeCreateModal();
    }
});

// Initialize
document.addEventListener('DOMContentLoaded', loadRoster);