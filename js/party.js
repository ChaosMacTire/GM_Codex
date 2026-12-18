/**
 * Party Management Logic
 * Handles party characters, inventories, currencies, guild ranks, and campaign scoping.
 */

const CLASSES = [
    'Artificer', 'Barbarian', 'Bard', 'Cleric', 'Druid', 'Fighter', 
    'Monk', 'Paladin', 'Ranger', 'Rogue', 'Sorcerer', 'Warlock', 'Wizard'
];

const RACES = [
    'Aarakocra', 'Aasimar', 'Bugbear', 'Centaur', 'Changeling', 'Dragonborn', 
    'Dwarf', 'Elf', 'Fairy', 'Firbolg', 'Genasi', 'Githyanki', 'Githzerai', 
    'Gnome', 'Goblin', 'Goliath', 'Half-Elf', 'Half-Orc', 'Halfling', 'Harengon', 
    'Hobgoblin', 'Human', 'Kenku', 'Kobold', 'Lizardfolk', 'Minotaur', 'Orc', 
    'Satyr', 'Shifter', 'Tabaxi', 'Tiefling', 'Tortle', 'Triton', 'Yuan-ti'
];

const XP_THRESHOLDS = [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000];

import { supabaseClient } from '../supabaseClient.js';

let party = [];
let cachedItemsDatabase = [];
window.allCharacterInventories = [];
window.weightEditStates = {};
window.itemEditStates = {}; 
window.inventorySearchQueries = {}; 
let targetGmId = null;
let activeCampaignId = null;

function parseFormattedCurrency(formattedStr) {
    if (!formattedStr || typeof formattedStr !== 'string') return 0;
    const match = formattedStr.match(/^([\d.]+)\s*(cp|sp|gp)$/i);
    if (!match) return 0;
    const amount = parseFloat(match[1]);
    const unit = match[2].toLowerCase();
    if (unit === 'cp') return amount;
    if (unit === 'sp') return amount * 10;
    if (unit === 'gp') return amount * 100;
    return 0;
}

function parseItemValue(rawVal) {
    if (rawVal !== undefined && rawVal !== null && rawVal !== '') {
        if (typeof rawVal === 'string' && /[\d.]+\s*(cp|sp|gp)/i.test(rawVal)) {
            return rawVal;
        }
        
        const numVal = typeof rawVal === 'number' ? rawVal : Number(rawVal);
        if (!isNaN(numVal) && numVal > 0) {
            const totalCopper = numVal;
            if (totalCopper < 10) return totalCopper + ' cp';
            if (totalCopper < 100) {
                const spVal = totalCopper / 10;
                return (spVal % 1 === 0 ? spVal : spVal.toFixed(1)) + ' sp';
            }
            const goldVal = totalCopper / 100;
            return goldVal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' gp';
        }
        
        if (typeof rawVal === 'string') {
            const parsed = parseFloat(rawVal);
            if (!isNaN(parsed) && parsed > 0) {
                const totalCopper = parsed;
                if (totalCopper < 10) return totalCopper + ' cp';
                if (totalCopper < 100) {
                    const spVal = totalCopper / 10;
                    return (spVal % 1 === 0 ? spVal : spVal.toFixed(1)) + ' sp';
                }
                const goldVal = totalCopper / 100;
                return goldVal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' gp';
            }
            return rawVal;
        }
    }
    return '—';
}

async function fetchParty() {
    try {
        activeCampaignId = sessionStorage.getItem('active_campaign_id');
        if (!activeCampaignId) {
            console.warn('No active campaign selected.');
            party = [];
            renderParty();
            return;
        }

        const { data, error } = await supabaseClient
            .from('party')
            .select('*')
            .eq('gm_user_id', targetGmId)
            .eq('campaign_id', activeCampaignId)
            .order('created_at', { ascending: true });
        
        if (error) throw error;
        
        const sortedData = (data || []).sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0));
        
        party = sortedData.map(row => ({
            id: row.id,
            characterName: row.character_name || '',
            playerName: row.player_name || '',
            cls: row.class || '',
            race: row.race || '',
            level: row.level || 1,
            xp: row.current_xp || 0,
            maxHp: row.max_hp || '',
            currentHp: row.current_hp || '',
            ac: row.ac || '',
            guildRank: row.guild_rank || 'F',
            passivePerception: row.passive_perception || '',
            spellSaveDC: row.spell_save_dc || '',
            classResources: row.class_resources || '',
            diseases: row.diseases || '',
            currency: row.currency || { pp: 0, gp: 0, sp: 0, cp: 0 },
            avatar_url: row.avatar_url || '',
            inventory: row.inventory || '',
            created_at: row.created_at || new Date().toISOString(),
            isSaved: true
        }));
        
        await refreshAllInventories();
    } catch (error) {
        console.error('Error fetching party:', error);
        party = [];
        await refreshAllInventories();
    }
}

async function refreshAllInventories() {
    activeCampaignId = sessionStorage.getItem('active_campaign_id');
    if (!activeCampaignId) return;

    const charIds = party.map(p => String(p.id));
    
    const { data: inventories } = await supabaseClient.from('character_inventory').select('*');
    window.allCharacterInventories = (inventories || []).filter(i => {
        return i.owner_name === 'PARTY_STASH' || charIds.includes(String(i.owner_name));
    });

    await fetchAndRenderPartyInventory();
    renderParty();
}

async function fetchItemsMasterList() {
    const itemFiles = ['./data/items.json', './data/items-base.json', './data/item-values-patch.json'];
    let combinedItems = [];
    const valuePatchMap = {};

    for (const filePath of itemFiles) {
        try {
            const response = await fetch(filePath);
            if (response.ok) {
                const data = await response.json();
                const list = data.item || data.items || data.patch || data;
                if (Array.isArray(list)) {
                    if (filePath.includes('patch')) {
                        list.forEach(p => {
                            if (p.name) valuePatchMap[p.name.toLowerCase().trim()] = p.value;
                        });
                    } else {
                        combinedItems.push(...list);
                    }
                }
            }
        } catch (err) {
            console.warn(`Could not load item file ${filePath}:`, err);
        }
    }

    cachedItemsDatabase = combinedItems.map(item => {
        const key = (item.name || '').toLowerCase().trim();
        const patchedVal = valuePatchMap[key];
        if (patchedVal !== undefined) {
            return { ...item, value: patchedVal };
        }
        return item;
    });

    if (cachedItemsDatabase.length === 0) {
        try {
            const { data: items, error } = await supabaseClient
                .from('items')
                .select('*')
                .order('name');
            if (!error && items) {
                cachedItemsDatabase = items;
            }
        } catch (e) {
            console.error("Could not load items from Supabase fallback:", e);
        }
    }
}

async function saveParty() {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (!session || !activeCampaignId) return;
    
    try {
        const dbCharacters = party.map(char => ({
            id: char.id,
            gm_user_id: targetGmId,
            campaign_id: activeCampaignId,
            character_name: char.characterName || null,
            player_name: char.playerName || null,
            class: char.cls || null,
            race: char.race || null,
            level: calculateLevel(parseInt(char.xp) || 0),
            current_xp: char.xp || 0,
            max_hp: char.maxHp || null,
            current_hp: char.currentHp || null,
            ac: char.ac || null,
            guild_rank: char.guildRank || 'F',
            passive_perception: char.passivePerception || null,
            spell_save_dc: char.spellSaveDC || null,
            class_resources: char.classResources || null,
            diseases: char.diseases || null,
            currency: char.currency || { pp: 0, gp: 0, sp: 0, cp: 0 },
            avatar_url: char.avatar_url || null,
            inventory: char.inventory || null,
            created_at: char.created_at || new Date().toISOString(),
            updated_at: new Date().toISOString()
        }));

        const { error } = await supabaseClient
            .from('party')
            .upsert(dbCharacters);

        if (error) throw error;
    } catch (error) {
        console.error('Error saving party:', error);
    }
}

async function deleteCharacter(id) {
    try {
        await supabaseClient.from('roster').delete().eq('party_id', id);
        await supabaseClient.from('party').delete().eq('id', id);
        party = party.filter(c => c.id !== id);
        renderParty();
    } catch (error) {
        console.error('Error deleting character:', error);
        party = party.filter(c => c.id !== id);
        renderParty();
    }
}

function calculateLevel(xp) {
    for (let i = XP_THRESHOLDS.length - 1; i >= 0; i--) {
        if (xp >= XP_THRESHOLDS[i]) return i + 1;
    }
    return 1;
}

function getXpProgress(xp) {
    const level = calculateLevel(xp);
    if (level === 20) return 100;
    const currentXpBase = XP_THRESHOLDS[level - 1];
    const nextLevelXp = XP_THRESHOLDS[level];
    return ((xp - currentXpBase) / (nextLevelXp - currentXpBase)) * 100;
}

window.updateCharacterRank = async (characterId, newRank) => {
    try {
        const char = party.find(c => String(c.id) === String(characterId));
        if (char) {
            char.guildRank = newRank;
        }
        const { error } = await supabaseClient
            .from('party')
            .update({ guild_rank: newRank })
            .eq('id', characterId);

        if (error) throw error;
        await saveParty();
        renderParty();
    } catch (err) {
        console.error("Error updating character guild rank:", err);
        alert("Failed to update guild rank.");
    }
};

const createField = (char, index, label, key, span, type = 'text', alwaysEditable = false) => {
  const isLocked = char.isSaved && !alwaysEditable;
  const value = char[key] || '';
  const content = isLocked
    ? `<div style="background: rgba(0,0,0,0.05); padding: 4px 8px; min-height: 28px; border: 1px solid transparent; width: 100%; box-sizing: border-box; font-size: 0.85rem; color: #111;">${value || '<span style="color:#a89f91; font-style:italic;">—</span>'}</div>`
    : `<input type="${type}" value="${value}" onchange="updateChar(${index}, '${key}', this.value)" class="border border-parchment-aged px-2 py-1 text-sm" style="width: 100%; box-sizing: border-box; background: rgba(255,255,255,0.5);">`;
  
  return `
  <div class="flex flex-col ${span}">
    <label class="text-[0.6rem] uppercase text-gold-dim" style="font-size: 0.65rem; color: #887855; text-transform: uppercase;">${label}</label>
    ${content}
  </div>
`;
};

const createDropdown = (char, index, label, key, span, options) => {
  const isLocked = char.isSaved;
  const value = char[key] || '';
  const content = isLocked
    ? `<div style="background: rgba(0,0,0,0.05); padding: 4px 8px; min-height: 28px; border: 1px solid transparent; width: 100%; box-sizing: border-box; font-size: 0.85rem; color: #111;">${value || '<span style="color:#a89f91; font-style:italic;">—</span>'}</div>`
    : `<select onchange="updateChar(${index}, '${key}', this.value)" class="border border-parchment-aged px-2 py-1 text-sm" style="width: 100%; box-sizing: border-box; background: rgba(255,255,255,0.5);">
        <option value="">— Select —</option>
        ${options.map(opt => `<option value="${opt}" ${value === opt ? 'selected' : ''}>${opt}</option>`).join('')}
       </select>`;

  return `
  <div class="flex flex-col ${span}">
    <label class="text-[0.6rem] uppercase text-gold-dim" style="font-size: 0.65rem; color: #887855; text-transform: uppercase;">${label}</label>
    ${content}
  </div>
`;
};

function processAndSortItems(items, searchQuery = '') {
    let filtered = items;
    if (searchQuery && searchQuery.trim() !== '') {
        const query = searchQuery.toLowerCase().trim();
        filtered = items.filter(i => {
            const iName = (i.item_name || i.name || '');
            const iType = (i.item_type || i.type || '');
            const iDesc = (i.description || '');
            return iName.toLowerCase().includes(query) ||
                   iType.toLowerCase().includes(query) ||
                   iDesc.toLowerCase().includes(query);
        });
    }

    return filtered.sort((a, b) => {
        const aEquipped = a.equipped ? 1 : 0;
        const bEquipped = b.equipped ? 1 : 0;

        if (aEquipped !== bEquipped) {
            return bEquipped - aEquipped; 
        }

        const nameA = (a.item_name || a.name || '').toLowerCase();
        const nameB = (b.item_name || b.name || '').toLowerCase();
        return nameA.localeCompare(nameB);
    });
}

function renderInventoryItemsHtml(items, destinationOptions, entityKey) {
    const currentSearch = window.inventorySearchQueries[entityKey] || '';
    const processedItems = processAndSortItems(items, currentSearch);

    let html = '';

    if (!processedItems || processedItems.length === 0) {
        html += '<em style="color:#666; font-size:0.8rem;">No items found</em>';
        return html;
    }

    html += processedItems.map(i => {
        const isEditing = window.itemEditStates[i.id] === true;
        const qty = parseInt(i.quantity) || 1;
        const isEquipped = i.equipped === true;
        const itemName = i.item_name || i.name || 'Unnamed Item';
        const itemType = i.item_type || i.type || 'General';
        const itemDesc = i.description || '';
        let displayValue = parseItemValue(i.value);
        const itemWeight = parseFloat(i.weight || 0) * qty;

        if (isEditing) {
            return `
            <div style="background: rgba(184,152,85,0.1); border: 1px solid #d3c4a9; padding: 6px; margin-bottom: 6px; border-radius: 4px; font-size: 0.8rem;">
                <div style="display: flex; gap: 4px; margin-bottom: 4px;">
                    <input type="text" id="edit-name-${i.id}" value="${itemName}" placeholder="Item Name" style="flex:2; padding:2px; font-size:0.8rem; background:#fff; border:1px solid #d3c4a9;">
                    <input type="text" id="edit-type-${i.id}" value="${itemType}" placeholder="Type" style="flex:1; padding:2px; font-size:0.8rem; background:#fff; border:1px solid #d3c4a9;">
                </div>
                <div style="display: flex; gap: 4px; margin-bottom: 4px;">
                    <input type="text" id="edit-value-${i.id}" value="${i.value !== null && i.value !== undefined ? i.value : ''}" placeholder="Value" style="flex:1; padding:2px; font-size:0.8rem; background:#fff; border:1px solid #d3c4a9;">
                    <input type="number" id="edit-qty-${i.id}" value="${qty}" min="1" placeholder="Qty" style="width:50px; padding:2px; font-size:0.8rem; background:#fff; border:1px solid #d3c4a9;" title="Quantity">
                    <input type="number" id="edit-weight-${i.id}" value="${i.weight || 0}" step="0.1" placeholder="Unit Wt" style="width:60px; padding:2px; font-size:0.8rem; background:#fff; border:1px solid #d3c4a9;" title="Unit Weight">
                </div>
                <div style="margin-bottom: 4px;">
                    <textarea id="edit-desc-${i.id}" placeholder="Notes / Description" style="width:100%; padding:2px; font-size:0.8rem; background:#fff; border:1px solid #d3c4a9;" rows="2">${itemDesc}</textarea>
                </div>
                <div style="display: flex; justify-content: flex-end; gap: 5px;">
                    <button type="button" onclick="window.saveInventoryItem(${i.id})" style="background:#2e7d32; color:white; border:none; padding:2px 8px; font-size:0.75rem; border-radius:3px; cursor:pointer;">💾 Save</button>
                    <button type="button" onclick="window.toggleEditInventoryItem(${i.id})" style="background:#666; color:white; border:none; padding:2px 8px; font-size:0.75rem; border-radius:3px; cursor:pointer;">Cancel</button>
                </div>
            </div>`;
        } else {
            return `
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 6px; border-bottom: 1px dashed rgba(0,0,0,0.1); padding-bottom: 4px; ${isEquipped ? 'background: rgba(184, 152, 85, 0.15); padding: 3px; border-radius: 3px;' : ''}">
                <div>
                    ${isEquipped ? '🛡️ <strong>[EQUIPPED]</strong> ' : '• '}
                    <span onclick="window.openPartyItemInspect('${itemName.replace(/'/g, "\\'")}')" style="color: #5a0f0f; font-weight: bold; cursor: pointer; text-decoration: underline;">${itemName}</span> 
                    <span style="color:#666;">(Qty: <strong>${qty}</strong> | ${displayValue} ea | ⚖️ ${itemWeight.toFixed(1)} lbs)</span>
                    ${itemDesc ? `<div style="font-size: 0.75rem; color: #555; white-space: pre-wrap; margin-top: 2px;">📝 ${itemDesc}</div>` : ''}
                </div>
                <div style="display: flex; gap: 4px; align-items: center; flex-shrink: 0;">
                    <button type="button" onclick="window.toggleEquipItem(${i.id}, ${!isEquipped})" title="${isEquipped ? 'Unequip Item' : 'Equip Item'}" style="background: ${isEquipped ? '#b89855' : '#555'}; color: white; border: none; padding: 2px 5px; cursor: pointer; font-size: 0.7rem; border-radius: 3px;">${isEquipped ? 'Unequip' : 'Equip'}</button>
                    <button type="button" onclick="window.toggleEditInventoryItem(${i.id})" title="Edit Item" style="background: #b89855; color: white; border: none; padding: 2px 5px; cursor: pointer; font-size: 0.7rem; border-radius: 3px;">✏️</button>
                    <select onchange="window.transferInventoryItem('${i.id}', this.value)" style="font-size: 0.7rem; padding: 2px; background: #fff; border: 1px solid #d3c4a9;" title="Transfer item">
                        <option value="" disabled selected>Transfer...</option>
                        ${destinationOptions}
                    </select>
                    <button onclick="window.deleteCharInventoryItem(${i.id})" title="Remove Item" style="background: #a94442; color: white; border: none; padding: 2px 6px; cursor: pointer; font-size: 0.7rem; border-radius: 3px;">✕</button>
                </div>
            </div>`;
        }
    }).join('');

    return html;
}

window.updateInventorySearch = (entityKey, query) => {
    window.inventorySearchQueries[entityKey] = query;
    
    if (entityKey === 'PARTY_STASH') {
        const container = document.getElementById('party-stash-items-list');
        if (container) {
            const items = (window.allCharacterInventories || []).filter(i => String(i.owner_name) === 'PARTY_STASH');
            const destinationOptions = party.map(p => `<option value="${p.id}">${p.characterName || 'Unnamed Hero'}</option>`).join('');
            container.innerHTML = renderInventoryItemsHtml(items, destinationOptions, 'PARTY_STASH');
        }
    } else {
        const container = document.getElementById(`char-inventory-list-${entityKey}`);
        if (container) {
            const charItems = (window.allCharacterInventories || []).filter(i => String(i.owner_name) === String(entityKey));
            const destinationOptions = [
                `<option value="PARTY_STASH">Shared Party Stash</option>`,
                ...party.filter(p => String(p.id) !== String(entityKey)).map(p => `<option value="${p.id}">${p.characterName || 'Unnamed Hero'}</option>`)
            ].join('');
            
            container.innerHTML = renderInventoryItemsHtml(charItems, destinationOptions, entityKey);
        }
    }
};

window.toggleEquipItem = async (itemId, setEquipped) => {
    const { error } = await supabaseClient.from('character_inventory').update({ equipped: setEquipped }).eq('id', itemId);
    if (error) {
        alert("Error updating equipped status: " + error.message);
        return;
    }
    await refreshAllInventories();
};

window.toggleEditInventoryItem = (itemId) => {
    window.itemEditStates[itemId] = !window.itemEditStates[itemId];
    refreshAllInventories();
};

window.saveInventoryItem = async (itemId) => {
    const nameInput = document.getElementById(`edit-name-${itemId}`);
    const typeInput = document.getElementById(`edit-type-${itemId}`);
    const valueInput = document.getElementById(`edit-value-${itemId}`);
    const qtyInput = document.getElementById(`edit-qty-${itemId}`);
    const weightInput = document.getElementById(`edit-weight-${itemId}`);
    const descInput = document.getElementById(`edit-desc-${itemId}`);

    const itemName = nameInput ? nameInput.value.trim() : '';
    if (!itemName) {
        alert("Item name cannot be empty.");
        return;
    }

    let valueNum = null;
    if (valueInput && valueInput.value.trim() !== '') {
        const rawVal = valueInput.value.trim();
        const parsed = parseFormattedCurrency(rawVal);
        if (parsed > 0) {
            valueNum = parsed;
        } else {
            const numVal = parseFloat(rawVal);
            if (!isNaN(numVal)) valueNum = numVal;
        }
    }

    const updatedData = {
        item_name: itemName,
        item_type: typeInput ? typeInput.value.trim() : 'General',
        value: valueNum,
        quantity: qtyInput ? parseInt(qtyInput.value) || 1 : 1,
        weight: weightInput ? parseFloat(weightInput.value) || 0 : 0,
        description: descInput ? descInput.value.trim() : ''
    };

    const { error } = await supabaseClient.from('character_inventory').update(updatedData).eq('id', itemId);
    if (error) {
        alert("Error updating item: " + error.message);
        return;
    }

    window.itemEditStates[itemId] = false;
    await refreshAllInventories();
};

const createCharacterInventoryUI = (char) => {
    const charItems = (window.allCharacterInventories || []).filter(i => String(i.owner_name) === String(char.id));
    const totalWeight = charItems.reduce((sum, i) => sum + (parseFloat(i.weight || 0) * (parseInt(i.quantity) || 1)), 0);
    const storedWeights = JSON.parse(localStorage.getItem('entityMaxWeights') || '{}');
    const maxWeight = storedWeights[char.id] || 150;
    const isEncumbered = totalWeight >= maxWeight;
    const openAccordions = JSON.parse(localStorage.getItem('openAccordions') || '{}');
    const isOpen = openAccordions[char.id] === true;
    const isWeightEditing = window.weightEditStates[char.id] === true;

    const destinationOptions = [
        `<option value="PARTY_STASH">Shared Party Stash</option>`,
        ...party.filter(p => String(p.id) !== String(char.id)).map(p => `<option value="${p.id}">${p.characterName || 'Unnamed Hero'}</option>`)
    ].join('');

    const curr = char.currency || { pp: 0, gp: 0, sp: 0, cp: 0 };
    const entityKey = String(char.id);

    return `
    <div class="col-6" style="margin-top: 10px;">
        <details ${isOpen ? 'open' : ''} ontoggle="window.toggleAccordionState('${char.id}', this.open)" style="border: 1px solid #d3c4a9; padding: 8px; border-radius: 4px; background: rgba(0,0,0,0.02);">
            <summary style="cursor: pointer; font-weight: bold; outline: none; display: flex; justify-content: space-between; align-items: center; font-size: 0.75rem; text-transform: uppercase; color: #887855;">
                <div style="display: flex; align-items: center; gap: 8px;">
                    <span>📦 Inventory (${totalWeight.toFixed(1)} / 
                    ${isWeightEditing 
                        ? `<input type="number" value="${maxWeight}" id="max-weight-${char.id}" style="width: 45px; background: #fff; border: 1px solid #d3c4a9; text-align: center;" onclick="event.stopPropagation()"> lbs)` 
                        : `<span style="font-weight:bold; color:#333;">${maxWeight}</span> lbs)`}
                    </span>
                    <button type="button" onclick="window.toggleWeightEdit('${char.id}', event)" style="font-size:0.65rem; background:#b89855; color:white; border:none; padding:1px 5px; border-radius:2px; cursor:pointer;">
                        ${isWeightEditing ? '💾 Save Weight' : '✏️ Edit'}
                    </button>
                </div>
                <div style="display: flex; align-items: center; gap: 4px; font-size: 0.65rem;" onclick="event.stopPropagation()">
                    <span>Pp:</span><input type="number" value="${curr.pp || 0}" onchange="window.updateCharCurrency('${char.id}', 'pp', this.value)" style="width: 35px; background: #fff; border: 1px solid #d3c4a9; text-align: center; font-size:0.75rem;">
                    <span>Gp:</span><input type="number" value="${curr.gp || 0}" onchange="window.updateCharCurrency('${char.id}', 'gp', this.value)" style="width: 35px; background: #fff; border: 1px solid #d3c4a9; text-align: center; font-size:0.75rem;">
                    <span>Sp:</span><input type="number" value="${curr.sp || 0}" onchange="window.updateCharCurrency('${char.id}', 'sp', this.value)" style="width: 35px; background: #fff; border: 1px solid #d3c4a9; text-align: center; font-size:0.75rem;">
                    <span>Cp:</span><input type="number" value="${curr.cp || 0}" onchange="window.updateCharCurrency('${char.id}', 'cp', this.value)" style="width: 35px; background: #fff; border: 1px solid #d3c4a9; text-align: center; font-size:0.75rem;">
                </div>
            </summary>
            ${isEncumbered ? '<div style="color: #d9534f; font-weight: bold; font-size: 0.75rem; margin: 4px 0;">⚠️ MAX ENCUMBERANCE</div>' : ''}
            
            <details style="margin: 8px 0; border: 1px dashed #d3c4a9; border-radius: 3px; background: rgba(184, 152, 85, 0.05);" onclick="event.stopPropagation()">
                <summary style="cursor: pointer; padding: 5px 8px; font-size: 0.75rem; color: #887855; font-weight: bold; text-transform: uppercase;">+ Add Item Manually</summary>
                <div style="padding: 6px; display: flex; gap: 5px; flex-wrap: wrap;">
                    <input type="text" id="char-item-search-${char.id}" placeholder="Item Name / Autocomplete" style="flex: 2; padding: 3px; font-size: 0.8rem; background: #fff; border: 1px solid #d3c4a9;">
                    <input type="text" id="char-item-type-${char.id}" placeholder="Type" style="flex: 1; padding: 3px; font-size: 0.8rem; background: #fff; border: 1px solid #d3c4a9;">
                    <input type="text" id="char-item-value-${char.id}" placeholder="Value" style="flex: 1; padding: 3px; font-size: 0.8rem; background: #fff; border: 1px solid #d3c4a9;">
                    <input type="number" id="char-item-qty-${char.id}" value="1" min="1" placeholder="Qty" style="width: 45px; padding: 3px; font-size: 0.8rem; background: #fff; border: 1px solid #d3c4a9;">
                    <input type="number" id="char-item-weight-${char.id}" placeholder="Wt" step="0.1" style="width: 50px; padding: 3px; font-size: 0.8rem; background: #fff; border: 1px solid #d3c4a9;">
                    <textarea id="char-item-desc-${char.id}" placeholder="Notes / Description" style="width: 100%; padding: 3px; font-size: 0.8rem; background: #fff; border: 1px solid #d3c4a9;" rows="1"></textarea>
                    <button type="button" onclick="window.addCharacterInventoryItem('${char.id}')" style="background: #b89855; color: white; border: none; padding: 3px 8px; font-size: 0.75rem; cursor: pointer; border-radius: 2px; width: 100%;">+ Save Item</button>
                </div>
            </details>

            <div style="margin-bottom: 6px; margin-top: 8px;" onclick="event.stopPropagation()">
                <input type="text" value="${window.inventorySearchQueries[char.id] || ''}" placeholder="🔍 Search inventory..." oninput="window.updateInventorySearch('${char.id}', this.value)" style="width: 100%; padding: 3px 6px; font-size: 0.75rem; background: #fff; border: 1px solid #d3c4a9; box-sizing: border-box;">
            </div>

            <div style="margin-top: 6px; font-size: 0.85rem; max-height: 200px; overflow-y: auto;" id="char-inventory-list-${char.id}">
                ${renderInventoryItemsHtml(charItems, destinationOptions, entityKey)}
            </div>
        </details>
    </div>
    `;
};

window.toggleWeightEdit = (entityId, e) => {
    e.stopPropagation();
    if (!window.weightEditStates[entityId]) {
        window.weightEditStates[entityId] = true;
    } else {
        const input = document.getElementById(`max-weight-${entityId}`);
        if (input) {
            const storedWeights = JSON.parse(localStorage.getItem('entityMaxWeights') || '{}');
            storedWeights[entityId] = parseFloat(input.value) || 150;
            localStorage.setItem('entityMaxWeights', JSON.stringify(storedWeights));
        }
        window.weightEditStates[entityId] = false;
    }
    refreshAllInventories();
};

window.updateCharCurrency = async (entityId, coinType, val) => {
    const char = party.find(c => String(c.id) === String(entityId));
    if (char) {
        if (typeof char.currency !== 'object' || char.currency === null) {
            char.currency = { pp: 0, gp: 0, sp: 0, cp: 0 };
        }
        char.currency[coinType] = parseInt(val) || 0;
        await saveParty();
    }
};

window.uploadCharacterPortrait = async (charId, event) => {
    const file = event.target.files[0];
    if (!file) return;

    const fileExt = file.name.split('.').pop();
    const fileName = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}.${fileExt}`;
    const filePath = `${fileName}`;

    const { error: uploadError } = await supabaseClient.storage
        .from('portraits')
        .upload(filePath, file, { upsert: true });

    if (uploadError) {
        alert("Error uploading portrait: " + uploadError.message);
        return;
    }

    const { data } = supabaseClient.storage
        .from('portraits')
        .getPublicUrl(filePath);

    const publicUrl = data?.publicUrl;
    const char = party.find(c => String(c.id) === String(charId));
    if (char && publicUrl) {
        char.avatar_url = publicUrl;
        await saveParty();
        renderParty();
        alert("Portrait uploaded and saved successfully!");
    }
};

window.toggleAccordionState = (entityId, isOpen) => {
    const openAccordions = JSON.parse(localStorage.getItem('openAccordions') || '{}');
    openAccordions[entityId] = isOpen;
    localStorage.setItem('openAccordions', JSON.stringify(openAccordions));
};

window.deleteCharInventoryItem = async (itemId) => {
    const { error } = await supabaseClient.from('character_inventory').delete().eq('id', itemId);
    if (error) {
        alert("Error deleting item: " + error.message);
        return;
    }
    await refreshAllInventories();
};

window.transferInventoryItem = async (itemId, targetOwner) => {
    if (!targetOwner) return;
    const { error } = await supabaseClient.from('character_inventory').update({ owner_name: targetOwner }).eq('id', itemId);
    if (error) {
        alert("Error transferring item: " + error.message);
        return;
    }
    await refreshAllInventories();
};

const createXpBar = (char, index) => {
    const xp = parseInt(char.xp || 0);
    const level = calculateLevel(xp);
    const progress = getXpProgress(xp);
    const nextXp = level < 20 ? XP_THRESHOLDS[level] : 'Max';

    return `
    <div class="flex flex-col col-2">
        <label class="text-[0.6rem] uppercase text-gold-dim" style="font-size: 0.65rem; color: #887855; text-transform: uppercase;">Level ${level}</label>
        <div class="xp-container" onclick="promptXp(${index}, ${xp})" style="cursor: pointer;" title="Click to edit XP">
            <div class="xp-bar" style="width: ${progress}%"></div>
        </div>
        <div class="xp-text">${xp} / ${nextXp} XP</div>
    </div>`;
};

const createClassResourcesUI = (char) => {
    if (!char.cls) return ''; 
    const level = calculateLevel(char.xp || 0);
    const resources = getClassResources(char.cls, level);
    if (resources.length === 0) return '';

    const resourceCards = resources.map(r => `
        <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; border: 1px solid rgba(184, 152, 85, 0.3); background: rgba(184, 152, 85, 0.07); padding: 8px 12px; min-width: 90px; text-align: center;">
            <span style="font-size: 1.15rem; color: #b89855; line-height: 1;">${r.value}</span>
            <span style="font-size: 0.55rem; text-transform: uppercase; color: #887855; margin-top: 4px; letter-spacing: 0.05em;">${r.label}</span>
        </div>
    `).join('');

    return `
    <div class="col-6" style="margin-top: 15px; border-top: 1px solid rgba(211, 196, 169, 0.6); padding-top: 15px;">
        <div style="font-size: 0.65rem; color: #887855; text-transform: uppercase; margin-bottom: 10px; letter-spacing: 0.1em;">
            ${char.cls} RESOURCES <span style="font-style: italic; text-transform: none; font-size: 0.65rem; letter-spacing: normal;">(Lv ${level})</span>
        </div>
        <div style="display: flex; flex-wrap: wrap; gap: 10px;">
            ${resourceCards}
        </div>
    </div>
    `;
};

async function fetchAndRenderPartyInventory() {
    const container = document.getElementById('party-global-inventory-container');
    if (!container) return;

    const { data: inventories, error } = await supabaseClient.from('character_inventory').select('*').eq('owner_name', 'PARTY_STASH');
    if (error) return;

    const items = inventories || [];
    const totalWeight = items.reduce((sum, i) => sum + (parseFloat(i.weight || 0) * (parseInt(i.quantity) || 1)), 0);
    const storedWeights = JSON.parse(localStorage.getItem('entityMaxWeights') || '{}');
    const maxWeight = storedWeights['PARTY_STASH'] || 100;
    const isEncumbered = totalWeight >= maxWeight;
    const openAccordions = JSON.parse(localStorage.getItem('openAccordions') || '{}');
    const isPartyOpen = openAccordions['PARTY_STASH'] !== undefined ? openAccordions['PARTY_STASH'] : true;
    const isStashWeightEditing = window.weightEditStates['PARTY_STASH'] === true;

    const destinationOptions = party.map(p => `<option value="${p.id}">${p.characterName || 'Unnamed Hero'}</option>`).join('');

    let html = `
        <details ${isPartyOpen ? 'open' : ''} ontoggle="window.togglePartyAccordion(this.open)" style="margin-bottom: 5px; border: 1px solid var(--border-gold, #d3c4a9); padding: 8px; border-radius: 4px; background: rgba(0,0,0,0.02);">
            <summary style="cursor: pointer; font-weight: bold; outline: none; display: flex; justify-content: space-between; align-items: center;">
                <div style="display: flex; align-items: center; gap: 8px;">
                    <span>🔒 Shared Party Stash (${totalWeight.toFixed(1)} / 
                    ${isStashWeightEditing 
                        ? `<input type="number" value="${maxWeight}" id="max-weight-PARTY_STASH" style="width: 50px; background: #fff; border: 1px solid #d3c4a9; text-align: center;" onclick="event.stopPropagation()"> lbs)` 
                        : `<span style="font-weight:bold; color:#333;">${maxWeight}</span> lbs)`}
                    </span>
                    <button type="button" onclick="window.toggleWeightEdit('PARTY_STASH', event)" style="font-size:0.65rem; background:#b89855; color:white; border:none; padding:1px 5px; border-radius:2px; cursor:pointer;">
                        ${isStashWeightEditing ? '💾 Save Weight' : '✏️ Edit'}
                    </button>
                </div>
            </summary>
            ${isEncumbered ? '<div style="color: #d9534f; font-weight: bold; font-size: 0.8rem; margin: 4px 0;">⚠️ MAX ENCUMBERANCE</div>' : ''}
            
            <details style="margin: 8px 0; border: 1px dashed #d3c4a9; border-radius: 3px; background: rgba(184, 152, 85, 0.05);" onclick="event.stopPropagation()">
                <summary style="cursor: pointer; padding: 5px 8px; font-size: 0.75rem; color: #887855; font-weight: bold; text-transform: uppercase;">+ Add Item to Stash Manually</summary>
                <div style="padding: 6px; display: flex; gap: 5px; flex-wrap: wrap;">
                    <input type="text" id="party-item-search" placeholder="Item Name / Autocomplete" style="flex: 2; padding: 3px; font-size: 0.8rem; background: #fff; border: 1px solid #d3c4a9;">
                    <input type="text" id="party-item-type" placeholder="Type" style="flex: 1; padding: 3px; font-size: 0.8rem; background: #fff; border: 1px solid #d3c4a9;">
                    <input type="text" id="party-item-value" placeholder="Value" style="flex: 1; padding: 3px; font-size: 0.8rem; background: #fff; border: 1px solid #d3c4a9;">
                    <input type="number" id="party-item-qty" value="1" min="1" placeholder="Qty" style="width: 45px; padding: 3px; font-size: 0.8rem; background: #fff; border: 1px solid #d3c4a9;">
                    <input type="number" id="party-item-weight" placeholder="Wt" step="0.1" style="width: 50px; padding: 3px; font-size: 0.8rem; background: #fff; border: 1px solid #d3c4a9;">
                    <textarea id="party-item-desc" placeholder="Notes / Description" style="width: 100%; padding: 3px; font-size: 0.8rem; background: #fff; border: 1px solid #d3c4a9;" rows="1"></textarea>
                    <button type="button" onclick="window.addPartyInventoryItem()" style="background: #b89855; color: white; border: none; padding: 3px 8px; font-size: 0.75rem; cursor: pointer; border-radius: 2px; width: 100%;">+ Save Item</button>
                </div>
            </details>

            <div style="margin-bottom: 6px; margin-top: 8px;" onclick="event.stopPropagation()">
                <input type="text" value="${window.inventorySearchQueries['PARTY_STASH'] || ''}" placeholder="🔍 Search inventory..." oninput="window.updateInventorySearch('PARTY_STASH', this.value)" style="width: 100%; padding: 3px 6px; font-size: 0.75rem; background: #fff; border: 1px solid #d3c4a9; box-sizing: border-box;">
            </div>

            <div style="margin-top: 6px; font-size: 0.85rem; max-height: 250px; overflow-y: auto;" id="party-stash-items-list">
    `;

    html += renderInventoryItemsHtml(items, destinationOptions, 'PARTY_STASH');
    html += `</div></details>`;
    container.innerHTML = html;
    setupItemAutocomplete();
}

window.togglePartyAccordion = (isOpen) => {
    const openAccordions = JSON.parse(localStorage.getItem('openAccordions') || '{}');
    openAccordions['PARTY_STASH'] = isOpen;
    localStorage.setItem('openAccordions', JSON.stringify(openAccordions));
};

window.deletePartyInventoryItem = async (itemId) => {
    const { error } = await supabaseClient.from('character_inventory').delete().eq('id', itemId);
    if (error) {
        alert("Error deleting item: " + error.message);
        return;
    }
    await refreshAllInventories();
};

function setupItemAutocomplete() {
    const setupInput = (searchInputId, typeInputId, valueInputId, weightInputId, descInputId) => {
        const searchInput = document.getElementById(searchInputId);
        if (!searchInput) return;

        let dropdown = document.getElementById(`${searchInputId}-dropdown`);
        if (!dropdown) {
            dropdown = document.createElement('div');
            dropdown.id = `${searchInputId}-dropdown`;
            dropdown.style.cssText = 'position: absolute; background: #fffbf0; border: 1px solid #d3c4a9; max-height: 200px; overflow-y: auto; z-index: 2000; width: calc(100% - 10px); box-shadow: 0 4px 8px rgba(0,0,0,0.2); display: none;';
            searchInput.parentNode.style.position = 'relative';
            searchInput.parentNode.appendChild(dropdown);
        }

        searchInput.addEventListener('input', (e) => {
            const query = e.target.value.toLowerCase().trim();
            if (query.length < 2) {
                dropdown.style.display = 'none';
                return;
            }

            const matches = cachedItemsDatabase.filter(item => item.name && item.name.toLowerCase().includes(query)).slice(0, 15);
            if (matches.length === 0) {
                dropdown.style.display = 'none';
                return;
            }

            dropdown.innerHTML = matches.map(item => {
                const itemValCp = typeof item.value_gp === 'number' ? item.value_gp * 100 : (item.value_cp || 1000);
                const displayVal = parseItemValue(itemValCp);
                return `
                    <div class="autocomplete-item" style="padding: 6px 10px; cursor: pointer; border-bottom: 1px solid #d3c4a9; font-size: 0.85rem;" 
                         data-name="${item.name.replace(/"/g, '&quot;')}" 
                         data-type="${item.type || item.item_type || 'Gear'}" 
                         data-weight="${item.weight || 0}" 
                         data-value="${itemValCp}"
                         data-desc="${(item.description || '').replace(/"/g, '&quot;')}">
                        <strong>${item.name}</strong> <span style="color: #666; font-size: 0.75rem;">(${item.rarity || 'Common'} — ${displayVal})</span>
                    </div>
                `;
            }).join('');
            dropdown.style.display = 'block';

            dropdown.querySelectorAll('.autocomplete-item').forEach(el => {
                el.addEventListener('click', () => {
                    searchInput.value = el.dataset.name;
                    const typeInput = document.getElementById(typeInputId);
                    const weightInput = document.getElementById(weightInputId);
                    const valueInput = document.getElementById(valueInputId);
                    const descInput = document.getElementById(descInputId);

                    if (typeInput) typeInput.value = el.dataset.type;
                    if (weightInput) weightInput.value = el.dataset.weight;
                    if (valueInput) valueInput.value = el.dataset.value;
                    if (descInput && el.dataset.desc) descInput.value = el.dataset.desc;

                    dropdown.style.display = 'none';
                });
            });
        });

        document.addEventListener('click', (e) => {
            if (!searchInput.contains(e.target) && !dropdown.contains(e.target)) {
                dropdown.style.display = 'none';
            }
        });
    };

    setupInput('party-item-search', 'party-item-type', 'party-item-value', 'party-item-weight', 'party-item-desc');

    party.forEach(char => {
        setupInput(`char-item-search-${char.id}`, `char-item-type-${char.id}`, `char-item-value-${char.id}`, `char-item-weight-${char.id}`, `char-item-desc-${char.id}`);
    });
}

window.addPartyInventoryItem = async () => {
    const nameInput = document.getElementById('party-item-search');
    const typeInput = document.getElementById('party-item-type');
    const valueInput = document.getElementById('party-item-value');
    const qtyInput = document.getElementById('party-item-qty');
    const weightInput = document.getElementById('party-item-weight');
    const descInput = document.getElementById('party-item-desc');

    const itemName = nameInput ? nameInput.value.trim() : '';
    if (!itemName) {
        alert("Please enter an item name.");
        return;
    }

    let valueNum = null;
    if (valueInput && valueInput.value) {
        const rawVal = valueInput.value.trim();
        if (rawVal !== '') {
            const parsed = parseFormattedCurrency(rawVal);
            if (parsed > 0) {
                valueNum = parsed;
            } else {
                const numVal = parseFloat(rawVal);
                if (!isNaN(numVal) && numVal > 0) {
                    valueNum = numVal;
                }
            }
        }
    }

    const newItem = {
        owner_name: 'PARTY_STASH',
        item_name: itemName,
        item_type: typeInput ? typeInput.value.trim() || 'General' : 'General',
        value: valueNum,
        quantity: qtyInput ? parseInt(qtyInput.value) || 1 : 1,
        weight: weightInput && weightInput.value ? parseFloat(weightInput.value) : 0,
        description: descInput ? descInput.value.trim() : 'Manually added to party stash',
        equipped: false
    };

    const { error } = await supabaseClient.from('character_inventory').insert([newItem]);
    if (error) {
        alert("Error adding item: " + error.message);
        return;
    }

    await refreshAllInventories();
};

window.addCharacterInventoryItem = async (charId) => {
    const nameInput = document.getElementById(`char-item-search-${charId}`);
    const typeInput = document.getElementById(`char-item-type-${charId}`);
    const valueInput = document.getElementById(`char-item-value-${charId}`);
    const qtyInput = document.getElementById(`char-item-qty-${charId}`);
    const weightInput = document.getElementById(`char-item-weight-${charId}`);
    const descInput = document.getElementById(`char-item-desc-${charId}`);

    const itemName = nameInput ? nameInput.value.trim() : '';
    if (!itemName) {
        alert("Please enter an item name.");
        return;
    }

    let valueNum = null;
    if (valueInput && valueInput.value) {
        const rawVal = valueInput.value.trim();
        if (rawVal !== '') {
            const parsed = parseFormattedCurrency(rawVal);
            if (parsed > 0) {
                valueNum = parsed;
            } else {
                const numVal = parseFloat(rawVal);
                if (!isNaN(numVal) && numVal > 0) {
                    valueNum = numVal;
                }
            }
        }
    }

    const newItem = {
        owner_name: String(charId),
        item_name: itemName,
        item_type: typeInput ? typeInput.value.trim() || 'General' : 'General',
        value: valueNum,
        quantity: qtyInput ? parseInt(qtyInput.value) || 1 : 1,
        weight: weightInput && weightInput.value ? parseFloat(weightInput.value) : 0,
        description: descInput ? descInput.value.trim() : 'Manually added to character inventory',
        equipped: false
    };

    const { error } = await supabaseClient.from('character_inventory').insert([newItem]);
    if (error) {
        alert("Error adding item: " + error.message);
        return;
    }

    await refreshAllInventories();
};

function renderParty() {
    const list = document.getElementById('party-list');
    if (!list) return;
    
    list.innerHTML = party.map((char, i) => {
        const isCaster = ['Artificer', 'Bard', 'Cleric', 'Druid', 'Paladin', 'Ranger', 'Sorcerer', 'Warlock', 'Wizard'].includes(char.cls);
        const toggleButton = char.isSaved
            ? `<button onclick="toggleSave(${i})" style="font-size: 0.65rem; padding: 4px 10px; cursor: pointer; text-transform: uppercase; background: rgba(0,0,0,0.05); border: 1px solid #d3c4a9; color: #555;">Edit</button>`
            : `<button onclick="toggleSave(${i})" style="font-size: 0.65rem; padding: 4px 10px; cursor: pointer; text-transform: uppercase; background: linear-gradient(to bottom right, #e0d0a7, #b89855); border: 1px solid #b89855; color: #111;">Save</button>`;

        const availableRanks = ['F', 'E', 'D', 'C', 'B', 'A', 'S', 'SS'];

        return `
        <div class="party-card">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px;">
                <h4 style="margin: 0; color: #5a0f0f; text-transform: uppercase; letter-spacing: 0.1em;">${char.characterName || 'New Character'}</h4>
                <div style="display: flex; gap: 6px; align-items: center;">
                    <div style="display: flex; align-items: center; gap: 4px; background: rgba(184,152,85,0.1); padding: 2px 6px; border: 1px solid #b89855; border-radius: 3px;">
                        <span style="font-size: 0.65rem; font-weight: bold; color: #5a0f0f;">Rank:</span>
                        <select onchange="window.updateCharacterRank('${char.id}', this.value)" style="font-size: 0.75rem; background: #fffbf0; border: none; cursor: pointer; font-weight: bold; color: #5a0f0f;">
                            ${availableRanks.map(r => `<option value="${r}" ${(char.guildRank || 'F') === r ? 'selected' : ''}>Rank ${r}</option>`).join('')}
                        </select>
                    </div>
                    ${toggleButton}
                    <button onclick="removeChar(${i})" style="font-size: 0.65rem; padding: 4px 10px; cursor: pointer; text-transform: uppercase; background: #5a0f0f; color: #fffbf0; border: 1px solid #c92a2a;">Remove</button>
                </div>
            </div>
            
            <div class="grid-6">
                ${createField(char, i, 'Character Name', 'characterName', 'col-2')}
                ${createField(char, i, 'Player Name', 'playerName', 'col-2')}
                ${createXpBar(char, i)}

                ${createDropdown(char, i, 'Class', 'cls', 'col-3', CLASSES)}
                ${createDropdown(char, i, 'Race', 'race', 'col-3', RACES)}

                ${createField(char, i, 'Max HP', 'maxHp', 'col-2', 'number')}
                ${createField(char, i, 'Current HP', 'currentHp', 'col-2', 'number', true)}
                ${createField(char, i, 'Armor Class', 'ac', 'col-2', 'number')}

                ${createField(char, i, 'Passive Perception', 'passivePerception', 'col-3', 'number')}
                ${isCaster ? createField(char, i, 'Spell Save DC', 'spellSaveDC', 'col-3', 'number') : `<div class="col-3"></div>`}
                
                <div class="col-6" style="margin-top: 10px;">
                    <label class="text-[0.6rem] uppercase text-gold-dim" style="font-size: 0.65rem; color: #887855; text-transform: uppercase;">Character Portrait (File Upload)</label>
                    <input type="file" accept="image/*" onchange="window.uploadCharacterPortrait('${char.id}', event)" style="width: 100%; font-size: 0.8rem; background: rgba(255,255,255,0.5); border: 1px solid #d3c4a9; padding: 4px;">
                </div>

                ${createClassResourcesUI(char)}
                
                <div class="col-6" style="margin-top:10px;">
                    <label style="font-size: 0.65rem; color: #887855; text-transform: uppercase;">Diseases/Curses</label>
                    <textarea onchange="updateChar(${i}, 'diseases', this.value)" style="width:100%;" rows="2">${char.diseases || ''}</textarea>
                    <div style="font-size:0.7rem; color: #b89855; text-decoration: underline; cursor: pointer; margin-top: 5px;" onclick="window.showAllStatuses()">View Diseases Reference</div>
                </div>
                ${createCharacterInventoryUI(char)}
            </div>
        </div>
    `}).join('');

    setupItemAutocomplete();
}

window.updateChar = async (index, key, value) => {
    party[index][key] = value;
    if (key === 'xp') {
        party[index].level = calculateLevel(parseInt(value) || 0);
    }
    await saveParty();
    if (key === 'cls' || key === 'xp') renderParty();
};

window.promptXp = async (index, currentXp) => {
    const newXp = prompt("Enter new total Experience Points (XP):", currentXp);
    if (newXp !== null && !isNaN(newXp)) {
        party[index].xp = parseInt(newXp);
        party[index].level = calculateLevel(parseInt(newXp) || 0);
        await saveParty();
        renderParty();
    }
};

window.toggleSave = async (index) => {
    party[index].isSaved = !party[index].isSaved;
    await saveParty();
    renderParty();
};

window.removeChar = async (index) => {
    if (confirm('Remove this character?')) {
        const id = party[index].id;
        await deleteCharacter(id);
    }
};

document.addEventListener('DOMContentLoaded', async () => {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (session?.user) {
        targetGmId = session.user.id;
    } else {
        console.warn('No authenticated user session found');
    }

    await fetchParty();
    await fetchItemsMasterList();
    setupItemAutocomplete();
});