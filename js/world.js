/**
 * World Lore Wiki Logic
 * Handles Supabase persistence, accordions, and specialized modals for all categories.
 */

import { supabaseClient as supabase } from '../supabaseClient.js';

let activeCampaignId = null;
let worldData = {
    cities: [],
    npcs: [],
    orgs: [],
    guilds: [],
    allies: [],
    enemies: []
};

// --- Initialization ---
document.addEventListener('DOMContentLoaded', () => {
    activeCampaignId = sessionStorage.getItem('active_campaign_id');
    loadAllData();
});

async function loadAllData() {
    activeCampaignId = sessionStorage.getItem('active_campaign_id');
    await Promise.all([
        loadCategory('cities'),
        loadCategory('npcs'),
        loadCategory('orgs'),
        loadCategory('guilds'),
        loadCategory('allies'),
        loadCategory('enemies')
    ]);
    renderAll();
}

async function loadCategory(category) {
    try {
        activeCampaignId = sessionStorage.getItem('active_campaign_id');
        let query = supabase
            .from('world_entries')
            .select('*')
            .eq('category', category);

        if (activeCampaignId) {
            query = query.eq('campaign_id', activeCampaignId);
        }

        const { data, error } = await query.order('created_at', { ascending: false });

        if (error) throw error;
        worldData[category] = (data || []).map(entry => ({ ...entry, isEditing: false }));
    } catch (error) {
        console.error(`Error loading ${category}:`, error);
        worldData[category] = [];
    }
}

async function saveCategory(category) {
    try {
        activeCampaignId = sessionStorage.getItem('active_campaign_id');

        let deleteQuery = supabase
            .from('world_entries')
            .delete()
            .eq('category', category);

        if (activeCampaignId) {
            deleteQuery = deleteQuery.eq('campaign_id', activeCampaignId);
        } else {
            deleteQuery = deleteQuery.is('campaign_id', null);
        }

        const { error: deleteError } = await deleteQuery;
        if (deleteError) throw deleteError;

        if (worldData[category].length > 0) {
            const entriesToInsert = worldData[category].map(entry => ({
                id: entry.id,
                name: entry.name,
                location: entry.location || null,
                reputation: entry.reputation || null,
                race: entry.race || null,
                age: entry.age || null,
                gender: entry.gender || null,
                appearance: entry.appearance || null,
                voice: entry.voice || null,
                notes: entry.notes || null,
                type: entry.type || null,
                leader: entry.leader || null,
                rank: entry.rank || null,
                stats: entry.stats || {},
                category: category,
                campaign_id: activeCampaignId || null
            }));

            const { error: insertError } = await supabase
                .from('world_entries')
                .insert(entriesToInsert);

            if (insertError) throw insertError;
        }

        await loadCategory(category);
        renderAll();
    } catch (error) {
        console.error(`Error saving ${category}:`, error);
        alert(`Failed to save ${category}. Please try again.`);
    }
}

async function saveData() {
    await Promise.all([
        saveCategory('cities'),
        saveCategory('npcs'),
        saveCategory('orgs'),
        saveCategory('guilds'),
        saveCategory('allies'),
        saveCategory('enemies')
    ]);
}

// --- UI Interaction ---
function toggleAccordion(element) {
    const content = element.nextElementSibling;
    const arrow = element.querySelector('span');
    content.classList.toggle('active');
    arrow.textContent = content.classList.contains('active') ? '▲' : '▼';
}

function openModal(id) {
    document.getElementById(id).classList.add('active');
}

function closeModal(id) {
    document.getElementById(id).classList.remove('active');
}

// Close modal on overlay click
document.addEventListener('click', (e) => {
    if (e.target.classList.contains('modal-overlay')) {
        e.target.classList.remove('active');
    }
});

// --- CRUD Operations ---
async function addEntry(category) {
    activeCampaignId = sessionStorage.getItem('active_campaign_id');
    let newEntry = { id: Date.now(), isEditing: false, campaign_id: activeCampaignId || null };

    if (category === 'cities') {
        const name = document.getElementById('city_name').value.trim();
        if (!name) return alert("Name is required.");
        newEntry = { 
            ...newEntry, 
            name, 
            location: document.getElementById('city_location').value.trim(), 
            reputation: document.getElementById('city_reputation').value.trim() 
        };
        ['city_name', 'city_location', 'city_reputation'].forEach(id => document.getElementById(id).value = '');
    } 
    else if (category === 'npcs') {
        const name = document.getElementById('npc_name').value.trim();
        if (!name) return alert("Name is required.");
        newEntry = { 
            ...newEntry, 
            name, 
            race: document.getElementById('npc_race').value.trim(), 
            age: document.getElementById('npc_age').value.trim(), 
            gender: document.getElementById('npc_gender').value.trim(), 
            appearance: document.getElementById('npc_appearance').value.trim(), 
            voice: document.getElementById('npc_voice').value.trim(), 
            notes: document.getElementById('npc_notes').value.trim() 
        };
        ['npc_name','npc_race','npc_age','npc_gender','npc_appearance','npc_voice','npc_notes'].forEach(id => document.getElementById(id).value = '');
    }
    else if (category === 'orgs') {
        const name = document.getElementById('org_name').value.trim();
        if (!name) return alert("Name is required.");
        newEntry = { 
            ...newEntry, 
            name, 
            type: document.getElementById('org_type').value.trim(), 
            leader: document.getElementById('org_leader').value.trim(), 
            notes: document.getElementById('org_notes').value.trim() 
        };
        ['org_name','org_type','org_leader','org_notes'].forEach(id => document.getElementById(id).value = '');
    }
    else if (category === 'guilds') {
        const name = document.getElementById('guild_name').value.trim();
        if (!name) return alert("Name is required.");
        newEntry = { 
            ...newEntry, 
            name, 
            rank: document.getElementById('guild_rank').value.trim(), 
            notes: document.getElementById('guild_notes').value.trim() 
        };
        ['guild_name','guild_rank','guild_notes'].forEach(id => document.getElementById(id).value = '');
    }
    else if (category === 'allies') {
        const name = document.getElementById('ally_name').value.trim();
        if (!name) return alert("Name is required.");
        newEntry = { 
            ...newEntry, 
            name, 
            location: document.getElementById('ally_location').value.trim(), 
            notes: document.getElementById('ally_notes').value.trim(), 
            stats: {} 
        };
        ['ally_name','ally_location','ally_notes'].forEach(id => document.getElementById(id).value = '');
    }
    else if (category === 'enemies') {
        const name = document.getElementById('enemy_name').value.trim();
        if (!name) return alert("Name is required.");
        newEntry = { 
            ...newEntry, 
            name, 
            notes: document.getElementById('enemy_notes').value.trim() 
        };
        ['enemy_name','enemy_notes'].forEach(id => document.getElementById(id).value = '');
    }

    worldData[category].unshift(newEntry);
    await saveData();
}

async function deleteEntry(category, id) {
    if (!confirm('Are you sure you want to delete this entry?')) return;
    
    try {
        const { error } = await supabase
            .from('world_entries')
            .delete()
            .eq('category', category)
            .eq('id', id);

        if (error) throw error;

        worldData[category] = worldData[category].filter(entry => entry.id !== id);
        renderAll();
    } catch (error) {
        console.error('Error deleting entry:', error);
        alert('Failed to delete entry. Please try again.');
    }
}

// --- Inline Editing Functions ---
function toggleEditEntry(category, id) {
    const entry = worldData[category].find(e => e.id === id);
    if (entry) {
        entry.isEditing = !entry.isEditing;
        renderAll();
    }
}

async function updateInlineField(category, id, field, value) {
    const entry = worldData[category].find(e => e.id === id);
    if (entry) {
        entry[field] = value;
    }
}

async function saveInlineEntry(category, id) {
    const entry = worldData[category].find(e => e.id === id);
    if (entry) {
        entry.isEditing = false;
        await saveData();
    }
}

// --- Specialized Modal Logic ---
function openAllyStats(id) {
    const ally = worldData.allies.find(a => a.id === id);
    if (!ally) return;

    document.getElementById('allyModalId').value = id;
    document.getElementById('allyModalName').innerText = `${ally.name} - Statblock`;
    
    const stats = ally.stats || {};
    ['ac', 'hp', 'speed', 'str', 'dex', 'con', 'int', 'wis', 'cha', 'attacks'].forEach(stat => {
        document.getElementById(`ally_${stat}`).value = stats[stat] || '';
    });

    openModal('allyModal');
}

async function saveAllyStatblock() {
    const id = parseInt(document.getElementById('allyModalId').value);
    const allyIndex = worldData.allies.findIndex(a => a.id === id);
    
    if (allyIndex > -1) {
        const updatedStats = {
            ac: document.getElementById('ally_ac').value.trim(),
            hp: document.getElementById('ally_hp').value.trim(),
            speed: document.getElementById('ally_speed').value.trim(),
            str: document.getElementById('ally_str').value.trim(),
            dex: document.getElementById('ally_dex').value.trim(),
            con: document.getElementById('ally_con').value.trim(),
            int: document.getElementById('ally_int').value.trim(),
            wis: document.getElementById('ally_wis').value.trim(),
            cha: document.getElementById('ally_cha').value.trim(),
            attacks: document.getElementById('ally_attacks').value.trim()
        };

        try {
            const { error } = await supabase
                .from('world_entries')
                .update({ stats: updatedStats })
                .eq('category', 'allies')
                .eq('id', id);

            if (error) throw error;

            worldData.allies[allyIndex].stats = updatedStats;
            renderAll();
            closeModal('allyModal');
        } catch (error) {
            console.error('Error saving ally stats:', error);
            alert('Failed to save ally stats. Please try again.');
        }
    }
}

// --- Render Logic ---
function renderAll() {
    renderList('cities', 'list_cities', (city) => {
        if (city.isEditing) {
            return `
                <input type="text" value="${city.name || ''}" onchange="updateInlineField('cities', ${city.id}, 'name', this.value)" style="width: 25%; padding: 2px 4px; font-size: 0.85rem;">
                <input type="text" value="${city.location || ''}" onchange="updateInlineField('cities', ${city.id}, 'location', this.value)" placeholder="Location" style="width: 35%; padding: 2px 4px; font-size: 0.85rem;">
                <input type="text" value="${city.reputation || ''}" onchange="updateInlineField('cities', ${city.id}, 'reputation', this.value)" placeholder="Reputation" style="width: 30%; padding: 2px 4px; font-size: 0.85rem;">
            `;
        }
        return `
            <span><strong>${city.name}</strong></span>
            <span>${city.location || ''}</span>
            <span><span class="entry-link" onclick="openModal('renownModal')">${city.reputation || 'Set Reputation'}</span></span>
        `;
    });

    renderList('npcs', 'list_npcs', (npc) => {
        if (npc.isEditing) {
            return `
                <div style="display:flex; flex-wrap:wrap; gap:4px; width:100%;">
                    <input type="text" value="${npc.name || ''}" onchange="updateInlineField('npcs', ${npc.id}, 'name', this.value)" placeholder="Name" style="flex: 1 1 20%; padding: 2px 4px; font-size: 0.85rem;">
                    <input type="text" value="${npc.race || ''}" onchange="updateInlineField('npcs', ${npc.id}, 'race', this.value)" placeholder="Race" style="flex: 1 1 15%; padding: 2px 4px; font-size: 0.85rem;">
                    <input type="text" value="${npc.age || ''}" onchange="updateInlineField('npcs', ${npc.id}, 'age', this.value)" placeholder="Age" style="flex: 1 1 10%; padding: 2px 4px; font-size: 0.85rem;">
                    <input type="text" value="${npc.gender || ''}" onchange="updateInlineField('npcs', ${npc.id}, 'gender', this.value)" placeholder="Gender" style="flex: 1 1 15%; padding: 2px 4px; font-size: 0.85rem;">
                    <input type="text" value="${npc.appearance || ''}" onchange="updateInlineField('npcs', ${npc.id}, 'appearance', this.value)" placeholder="Appearance" style="flex: 1 1 30%; padding: 2px 4px; font-size: 0.85rem;">
                    <input type="text" value="${npc.voice || ''}" onchange="updateInlineField('npcs', ${npc.id}, 'voice', this.value)" placeholder="Voice/Mannerisms" style="flex: 1 1 25%; padding: 2px 4px; font-size: 0.85rem;">
                    <input type="text" value="${npc.notes || ''}" onchange="updateInlineField('npcs', ${npc.id}, 'notes', this.value)" placeholder="Notes/Promises" style="flex: 1 1 70%; padding: 2px 4px; font-size: 0.85rem;">
                </div>
            `;
        }
        return `
            <div style="display: flex; flex-direction: column; gap: 2px; width: 100%;">
                <span><strong>${npc.name || 'Unnamed'}</strong> - ${[npc.race, npc.gender, npc.age].filter(Boolean).join(', ')}</span>
                <span style="font-size: 0.85em; color: #444;">${[npc.appearance, npc.voice, npc.notes].filter(Boolean).join(' | ')}</span>
            </div>
        `;
    });

    renderList('orgs', 'list_orgs', (org) => {
        if (org.isEditing) {
            return `
                <input type="text" value="${org.name || ''}" onchange="updateInlineField('orgs', ${org.id}, 'name', this.value)" placeholder="Name" style="width: 30%; padding: 2px 4px; font-size: 0.85rem;">
                <input type="text" value="${org.type || ''}" onchange="updateInlineField('orgs', ${org.id}, 'type', this.value)" placeholder="Type" style="width: 30%; padding: 2px 4px; font-size: 0.85rem;">
                <input type="text" value="${org.leader || ''}" onchange="updateInlineField('orgs', ${org.id}, 'leader', this.value)" placeholder="Leader" style="width: 30%; padding: 2px 4px; font-size: 0.85rem;">
            `;
        }
        return `
            <span><strong>${org.name}</strong></span>
            <span>${org.type || ''}</span>
            <span>${org.leader || ''}</span>
        `;
    });

    renderList('guilds', 'list_guilds', (guild) => {
        if (guild.isEditing) {
            return `
                <input type="text" value="${guild.name || ''}" onchange="updateInlineField('guilds', ${guild.id}, 'name', this.value)" placeholder="Name" style="width: 30%; padding: 2px 4px; font-size: 0.85rem;">
                <input type="text" value="${guild.rank || ''}" onchange="updateInlineField('guilds', ${guild.id}, 'rank', this.value)" placeholder="Rank" style="width: 30%; padding: 2px 4px; font-size: 0.85rem;">
                <input type="text" value="${guild.notes || ''}" onchange="updateInlineField('guilds', ${guild.id}, 'notes', this.value)" placeholder="Notes" style="width: 30%; padding: 2px 4px; font-size: 0.85rem;">
            `;
        }
        return `
            <span><strong>${guild.name}</strong></span>
            <span>${guild.rank || ''}</span>
            <span>${guild.notes || ''}</span>
        `;
    });

    renderList('allies', 'list_allies', (ally) => {
        if (ally.isEditing) {
            return `
                <input type="text" value="${ally.name || ''}" onchange="updateInlineField('allies', ${ally.id}, 'name', this.value)" placeholder="Name" style="width: 30%; padding: 2px 4px; font-size: 0.85rem;">
                <input type="text" value="${ally.location || ''}" onchange="updateInlineField('allies', ${ally.id}, 'location', this.value)" placeholder="Location" style="width: 30%; padding: 2px 4px; font-size: 0.85rem;">
                <input type="text" value="${ally.notes || ''}" onchange="updateInlineField('allies', ${ally.id}, 'notes', this.value)" placeholder="Notes" style="width: 30%; padding: 2px 4px; font-size: 0.85rem;">
            `;
        }
        return `
            <span><span class="entry-link" onclick="openAllyStats(${ally.id})">${ally.name}</span></span>
            <span>${ally.location || ''}</span>
            <span>${ally.notes || ''}</span>
        `;
    });

    renderList('enemies', 'list_enemies', (enemy) => {
        if (enemy.isEditing) {
            return `
                <input type="text" value="${enemy.name || ''}" onchange="updateInlineField('enemies', ${enemy.id}, 'name', this.value)" placeholder="Name" style="width: 45%; padding: 2px 4px; font-size: 0.85rem;">
                <input type="text" value="${enemy.notes || ''}" onchange="updateInlineField('enemies', ${enemy.id}, 'notes', this.value)" placeholder="Notes" style="width: 45%; padding: 2px 4px; font-size: 0.85rem;">
            `;
        }
        return `
            <span><strong>${enemy.name}</strong></span>
            <span>${enemy.notes || ''}</span>
        `;
    });
}

function renderList(category, elementId, formatRowCallback) {
    const container = document.getElementById(elementId);
    if (!container) return;

    if (!worldData[category] || worldData[category].length === 0) {
        container.innerHTML = '<div style="font-size: 0.8em; color: #666; font-style: italic;">No entries yet.</div>';
        return;
    }

    container.innerHTML = worldData[category].map(entry => {
        const toggleBtn = entry.isEditing
            ? `<button onclick="saveInlineEntry('${category}', ${entry.id})" style="font-size: 0.65rem; padding: 2px 6px; cursor: pointer; background: #b89855; color: white; border: none; border-radius: 2px; margin-right: 4px;">Save</button>`
            : `<button onclick="toggleEditEntry('${category}', ${entry.id})" style="font-size: 0.65rem; padding: 2px 6px; cursor: pointer; background: rgba(0,0,0,0.05); border: 1px solid #d3c4a9; color: #555; border-radius: 2px; margin-right: 4px;">Edit</button>`;

        return `
            <div class="entry-row" style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px;">
                <div style="display: flex; align-items: center; gap: 12px; flex: 1;">
                    ${formatRowCallback(entry)}
                </div>
                <div style="display: flex; align-items: center; gap: 4px;">
                    ${toggleBtn}
                    <span class="delete-btn" onclick="deleteEntry('${category}', ${entry.id})" style="cursor: pointer; color: #a94442; font-weight: bold; padding: 0 4px;">✕</span>
                </div>
            </div>
        `;
    }).join('');
}

// --- Expose functions to window for inline HTML event handlers ---
window.toggleAccordion = toggleAccordion;
window.addEntry = addEntry;
window.deleteEntry = deleteEntry;
window.openModal = openModal;
window.closeModal = closeModal;
window.openAllyStats = openAllyStats;
window.saveAllyStatblock = saveAllyStatblock;
window.toggleEditEntry = toggleEditEntry;
window.updateInlineField = updateInlineField;
window.saveInlineEntry = saveInlineEntry;