/**
 * Combat Loot & Inventory Extension Logic
 */

import { supabaseClient as supabase } from '../supabaseClient.js';

window.claimEntireMonsterLoot = claimEntireMonsterLoot;
window.clearAllCombatLoot = clearAllCombatLoot;
window.updateMaxWeight = updateMaxWeight;
window.deleteInventoryItem = deleteInventoryItem;
window.exportInventoryToParty = exportInventoryToParty;
window.toggleAccordionState = toggleAccordionState;

let cachedMasterItems = [];

async function loadMasterItemsForValidation() {
    if (cachedMasterItems.length > 0) return cachedMasterItems;
    const paths = ['./data/items.json', './data/items-base.json', './data/item-values-patch.json'];
    for (const path of paths) {
        try {
            const res = await fetch(path);
            if (res.ok) {
                const json = await res.json();
                const list = json.item || json.items || json;
                if (Array.isArray(list)) {
                    cachedMasterItems.push(...list);
                }
            }
        } catch (e) {
            console.error(`Failed to load items for validation from ${path}:`, e);
        }
    }
    return cachedMasterItems;
}

window.inspectCombatItem = async (itemName) => {
    localStorage.setItem('lastSelectedItem', itemName);
    window.location.href = 'items.html';
};

document.addEventListener('DOMContentLoaded', async () => {
    await loadMasterItemsForValidation();
    setInterval(() => {
        injectLootButtonsIntoCards();
    }, 500);

    loadAndRenderCombatLoot();
});

function injectLootButtonsIntoCards() {
    const cards = document.querySelectorAll('.tracker-card.card-enemy');
    cards.forEach(card => {
        const hpText = card.innerText;
        const hpMatch = hpText.match(/(\d+)\s*\/\s*(\d+)\s*HP/i);
        
        if (hpMatch) {
            const currentHp = parseInt(hpMatch[1]);
            const nameEl = card.querySelector('strong');
            const monsterName = nameEl ? nameEl.innerText.replace(/[▶◀]/g, '').trim() : 'Enemy';

            // Try to extract CR from the card
            const crMatch = hpText.match(/CR\s*[:=]\s*([\d.]+)/i);
            const monsterCR = crMatch ? parseFloat(crMatch[1]) : 0;

            const existingBtn = card.querySelector('.extension-loot-btn');

            if (currentHp <= 0) {
                if (!existingBtn) {
                    const btnContainer = document.createElement('div');
                    btnContainer.className = 'extension-loot-btn';
                    btnContainer.style.cssText = 'margin-top: 8px; border-top: 1px dashed #555; padding-top: 5px; text-align: right;';
                    btnContainer.innerHTML = `
                        <button onclick="window.generateMonsterLootDynamic('${monsterName.replace(/'/g, "\\'")}', ${monsterCR})" style="background: #4285F4; color: white; border: none; padding: 4px 8px; cursor: pointer; font-size: 0.8rem; border-radius: 3px;">
                            ✨ Generate Loot
                        </button>
                    `;
                    card.appendChild(btnContainer);
                }
            } else {
                if (existingBtn) existingBtn.remove();
            }
        }
    });
}

// Updated parseItemValue function to properly handle copper values
function parseItemValue(rawVal, rarity = 'Common') {
    // Handle null/undefined
    if (rawVal === undefined || rawVal === null || rawVal === '') {
        if (rarity === 'Uncommon') return '100 gp';
        if (rarity === 'Rare') return '500 gp';
        if (rarity === 'Very Rare') return '5,000 gp';
        if (rarity === 'Legendary') return '25,000 gp';
        return '10 gp';
    }

    // If it's already a formatted string (e.g., "50 gp", "1 cp"), return it as-is
    if (typeof rawVal === 'string' && /[a-zA-Z]/.test(rawVal)) {
        return rawVal;
    }

    // Convert numeric values (copper pieces) to formatted string
    const totalCopper = Number(rawVal);
    if (isNaN(totalCopper) || totalCopper === 0) return '0 gp';

    // If value is already in copper pieces (as it should be)
    if (totalCopper < 10) {
        return totalCopper + ' cp';
    }
    
    if (totalCopper < 100) {
        const spVal = totalCopper / 10;
        return (spVal % 1 === 0 ? spVal : spVal.toFixed(1)) + ' sp';
    }

    const goldVal = totalCopper / 100;
    // Format with commas for large numbers
    return goldVal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' gp';
}

// Updated generateMonsterLootDynamic function
window.generateMonsterLootDynamic = async function(monsterName, monsterCR = 0) {
    try {
        // 1. Fetch items from Supabase 'items' table - with proper column handling
        let dbItems = [];
        
        // Try with all columns first
        try {
            const result = await supabase
                .from('items')
                .select('name, item_type, rarity, value_gp, weight, description')
                .range(0, 1999);
            
            if (result.error) {
                // If weight column doesn't exist, try without it
                if (result.error.message && result.error.message.includes('column items.weight does not exist')) {
                    console.log('Weight column not found, fetching without weight...');
                    const fallbackResult = await supabase
                        .from('items')
                        .select('name, item_type, rarity, value_gp, description')
                        .range(0, 1999);
                    
                    if (fallbackResult.error) throw fallbackResult.error;
                    dbItems = fallbackResult.data || [];
                    // Add default weight to items
                    dbItems = dbItems.map(item => ({
                        ...item,
                        weight: 1.0 // Default weight
                    }));
                } else {
                    throw result.error;
                }
            } else {
                dbItems = result.data || [];
            }
        } catch (err) {
            console.error('Error fetching items:', err);
            // Try one more time with minimal columns
            const minimalResult = await supabase
                .from('items')
                .select('name, item_type, rarity, value_gp')
                .range(0, 1999);
            
            if (minimalResult.error) throw minimalResult.error;
            dbItems = minimalResult.data || [];
            dbItems = dbItems.map(item => ({
                ...item,
                weight: 1.0,
                description: `${item.name} - ${item.rarity || 'Common'} item`
            }));
        }

        const masterList = dbItems || [];

        if (masterList.length === 0) {
            throw new Error("No items found in your Supabase 'items' table.");
        }

        console.log(`🧠 Asking AI (via ai-proxy) for loot ideas for: ${monsterName}...`);

        // Create a compact list of available names to guide the AI toward items you actually own
        const itemNamesPool = masterList.map(i => i.name);

        // 2. The AI Prompt - includes rarity constraints and proper value format
        const promptText = `You are a D&D 5e loot generator. The players just defeated a monster called "${monsterName}" with Challenge Rating (CR) of ${monsterCR || 0}.

IMPORTANT RARITY CONSTRAINTS FOR THIS CR:
${monsterCR >= 17 ? "CR 17+: Very Rare and Legendary items only" : 
  monsterCR >= 11 ? "CR 11-16: Rare and Very Rare magic items only" :
  monsterCR >= 5 ? "CR 5-10: Uncommon and occasional Rare permanent magic items or gear" :
  "CR 0-4: Common, Uncommon, or minor consumables (potions, scrolls, or basic gear)"}

Suggest 1 to 3 items that make logical, thematic sense to find on this creature. 
Try to choose items from this available list if possible: ${JSON.stringify(itemNamesPool.slice(0, 300))}. 

CRITICAL FORMATTING RULES:
- Each item MUST include: name, rarity (must match the CR constraints above), value_gp (as a number representing copper pieces, e.g., 50 = 50 copper = 5 silver), and weight (in pounds)
- For reference: 1 gp = 10 sp = 100 cp, so "50 gp" would be 5000 copper, "5 sp" would be 50 copper, "10 cp" would be 10 copper
- If you create custom items, assign appropriate values: common items (5-50 cp), uncommon (50-500 cp), rare (500-5000 cp), very rare (5000-50000 cp), legendary (50000+ cp)

Output ONLY a valid JSON array of objects. Each object must have these exact keys: "name" (string), "rarity" (string), "value_gp" (number, in copper pieces), "weight" (number in lbs). 
Example: [{"name": "Potion of Healing", "rarity": "common", "value_gp": 5000, "weight": 0.5}, {"name": "Shortsword", "rarity": "uncommon", "value_gp": 1000, "weight": 2.0}]
Do not include any other text, markdown formatting, or explanations.`;

        // 3. Call the Supabase Edge Function
        const { data: aiRes, error: aiError } = await supabase.functions.invoke('ai-proxy', {
            body: { 
                action: 'generate-loot', 
                monster: monsterName,
                monsterCR: monsterCR || 0,
                prompt: promptText
            }
        });

        if (aiError) {
            throw new Error(`AI Edge Function error: ${aiError.message}`);
        }

        console.log("📦 1. Raw Edge Function Data:", aiRes); // <-- LOG 1

        // 4. Parse the AI's JSON array
        // The Edge function now returns { success: true, items: ["item1", "item2"] }
        let aiItems = aiRes?.items || [];
        
        // Fallback parsing just in case
        if (!aiItems || aiItems.length === 0) {
            try {
                aiItems = JSON.parse(aiRes?.result || "[]");
            } catch (e) {
                console.error("Parse error fallback:", e);
            }
        }

        console.log("📝 2. Parsed AI Items List:", aiItems); // <-- LOG 2

        // 5. Match the AI's choices directly against your Supabase items table records
        const selectedItems = [];
        for (const aiItem of aiItems) {
            // FIX: Correctly handle whether the AI returned a string ("Dagger") or an object ({"name": "Dagger"})
            const rawName = typeof aiItem === 'string' ? aiItem : aiItem.name;
            const searchName = String(rawName || '').toLowerCase().trim();
            
            if (!searchName) continue;
            
            console.log(`🔍 3a. Searching database for: "${searchName}"`); // <-- LOG 3
            
            // Try to find exact match in database
            let matchedItem = masterList.find(i => (i.name || '').toLowerCase().trim() === searchName);
            
            // Partial match fallback
            if (!matchedItem) {
                matchedItem = masterList.find(i => {
                    const dbName = (i.name || '').toLowerCase().trim();
                    return dbName === searchName || dbName.includes(searchName) || searchName.includes(dbName);
                });
            }

            if (matchedItem) {
                console.log(`✅ 3b. Matched with DB item: "${matchedItem.name}"`); // <-- LOG 4
                selectedItems.push({
                    name: matchedItem.name,
                    item_type: matchedItem.item_type || 'G',
                    rarity: matchedItem.rarity || 'common',
                    value_gp: matchedItem.value_gp || 1000,
                    weight: matchedItem.weight || 1.0
                });
            } else {
                console.log(`❌ 3c. No match found for "${searchName}", using raw name.`); // <-- LOG 5
                selectedItems.push({
                    name: rawName || "Adventuring Gear",
                    item_type: 'G',
                    rarity: 'common',
                    value_gp: 1000,
                    weight: 1.0
                });
            }
        }
        
        if (selectedItems.length === 0) {
             selectedItems.push({ 
                 name: "Pouch of Coins", 
                 item_type: 'G', 
                 rarity: 'common',
                 value_gp: 5000, 
                 weight: 1.0
            });
        }

        console.log("🛒 4. Final Selected Items for Loot Drop:", selectedItems); // <-- LOG 6

        // 6. Insert into Supabase combat_loot - ONLY include rarity in description, nothing else
        const lootItemsToInsert = selectedItems.map(item => {
            // Ensure value_gp is a number (copper pieces)
            const copperValue = typeof item.value_gp === 'number' ? item.value_gp : 1000;
            
            // Only store rarity in description
            const rarityText = item.rarity || 'common';
            const description = `Rarity: ${rarityText}`;

            return {
                monster_name: monsterName,
                item_name: item.name || "Adventuring Gear",
                item_type: item.item_type || "G",
                value: copperValue, // Store as copper pieces
                weight: item.weight || 1.0,
                description: description // Only contains rarity
            };
        });

        const { error: insertError } = await supabase.from('combat_loot').insert(lootItemsToInsert);
        if (insertError) throw insertError;

        await loadAndRenderCombatLoot();
        
    } catch (err) {
        console.error("Loot Generation Error:", err);
        alert("Error generating loot: " + (err.message || JSON.stringify(err)));
    }
};

// Updated renderItemNameHtml function
async function renderItemNameHtml(itemName) {
    const masterList = await loadMasterItemsForValidation();
    const exists = masterList.some(i => i.name && i.name.toLowerCase() === itemName.toLowerCase());

    if (exists) {
        return `<span onclick="window.inspectCombatItem('${itemName.replace(/'/g, "\\'")}')" style="color: #5a0f0f; font-weight: bold; cursor: pointer; text-decoration: underline;">${itemName}</span>`;
    }
    return `<strong>${itemName}</strong>`;
}

// Updated loadAndRenderCombatLoot function with proper rarity display
async function loadAndRenderCombatLoot() {
    const container = document.getElementById('combat-loot-container');
    if (!container) return;

    const { data: lootItems, error: lootError } = await supabase.from('combat_loot').select('*').is('looted_by', null);
    if (lootError) {
        container.innerHTML = '<p style="color: #b85555; font-size: 0.85rem;">⚠️ ' + lootError.message + '</p>';
        return;
    }

    const { data: partyMembers } = await supabase.from('party').select('id, character_name');
    const players = partyMembers || [];

    if (!lootItems || lootItems.length === 0) {
        container.innerHTML = '<p style="color: #666; font-style: italic;">No un-claimed loot drops available.</p>';
    } else {
        const groupedLoot = {};
        lootItems.forEach(item => {
            if (!groupedLoot[item.monster_name]) groupedLoot[item.monster_name] = [];
            groupedLoot[item.monster_name].push(item);
        });

        let html = `
            <div style="display: flex; justify-content: flex-end; margin-bottom: 10px;">
                <button type="button" onclick="window.clearAllCombatLoot()" style="background: #a94442; color: white; border: none; padding: 4px 10px; cursor: pointer; font-size: 0.8rem; border-radius: 3px;">Clear All Loot</button>
            </div>
        `;

        for (const monster of Object.keys(groupedLoot)) {
            html += `
                <div style="background: rgba(0,0,0,0.03); border: 1px solid var(--border-gold); padding: 10px; margin-bottom: 10px; border-radius: 4px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-gold); padding-bottom: 6px; margin-bottom: 8px;">
                        <h5 style="margin: 0; font-size: 0.95rem;">📦 Loot from: ${monster}</h5>
                        <div style="display: flex; gap: 6px; align-items: center;">
                            <select id="claim-all-select-${CSS.escape(monster)}" style="background: var(--bg-parchment); border: 1px solid var(--border-gold); font-size: 0.8rem; padding: 3px;">
                                <option value="">Give all to...</option>
                                <option value="COMBAT_PARTY_STASH">🔒 Shared Party Inventory</option>
                                ${players.map(p => `<option value="combat_${p.id}">${p.character_name}</option>`).join('')}
                            </select>
                            <button type="button" id="take-all-btn-${CSS.escape(monster)}" style="background: #2e7d32; color: white; border: none; padding: 3px 8px; cursor: pointer; font-size: 0.8rem; border-radius: 3px;">Take All</button>
                        </div>
                    </div>
            `;
            
            for (const item of groupedLoot[monster]) {
                const nameHtml = await renderItemNameHtml(item.item_name);
                
                // Extract rarity from description
                let rarityText = '';
                if (item.description) {
                    const rarityMatch = item.description.match(/Rarity:\s*(\w+\s*\w*)/i);
                    if (rarityMatch) {
                        rarityText = rarityMatch[1];
                    }
                }
                
                // Format the value properly from copper
                const formattedValue = parseItemValue(item.value);
                
                html += `
                    <div style="margin-bottom: 8px; font-size: 0.85rem; padding: 4px 0; border-bottom: 1px solid #eee;">
                        <div>
                            ${nameHtml} (${formattedValue} | ⚖️ ${item.weight} lbs)
                        </div>
                        ${rarityText ? `<div style="font-size: 0.75rem; color: #555; margin-top: 2px; padding-left: 4px;">Rarity: ${rarityText}</div>` : ''}
                    </div>
                `;
            }
            html += `</div>`;
        }

        container.innerHTML = html;

        Object.keys(groupedLoot).forEach(monster => {
            const btn = document.getElementById(`take-all-btn-${CSS.escape(monster)}`);
            if (btn) {
                btn.addEventListener('click', () => window.claimEntireMonsterLoot(monster));
            }
        });
    }

    await loadAndRenderInventories(players);
}

function toggleAccordionState(entityId, isOpen) {
    const openAccordions = JSON.parse(localStorage.getItem('openAccordions') || '{}');
    openAccordions[entityId] = isOpen;
    localStorage.setItem('openAccordions', JSON.stringify(openAccordions));
}

// Updated loadAndRenderInventories function
async function loadAndRenderInventories(players) {
    const invContainer = document.getElementById('party-inventory-container');
    if (!invContainer) return;

    const { data: inventories, error: invError } = await supabase.from('character_inventory').select('*');
    if (invError) {
        invContainer.innerHTML = '<p style="color: #b85555; font-size: 0.85rem;">⚠️ Error loading inventories.</p>';
        return;
    }

    const allItems = inventories || [];
    const storedWeights = JSON.parse(localStorage.getItem('entityMaxWeights') || '{}');
    const openAccordions = JSON.parse(localStorage.getItem('openAccordions') || '{}');

    const partyStashItems = allItems.filter(i => i.owner_name === 'COMBAT_PARTY_STASH');
    const partyTotalWeight = partyStashItems.reduce((sum, i) => sum + parseFloat(i.weight || 0), 0);
    const partyMaxWeight = storedWeights['COMBAT_PARTY_STASH'] || 100;
    const partyIsEncumbered = partyTotalWeight >= partyMaxWeight;
    const isPartyOpen = openAccordions['COMBAT_PARTY_STASH'] !== undefined ? openAccordions['COMBAT_PARTY_STASH'] : true;

    let partyStashHtml = '';
    for (const i of partyStashItems) {
        const nameHtml = await renderItemNameHtml(i.item_name);
        partyStashHtml += `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; border-bottom: 1px dashed rgba(0,0,0,0.1); padding-bottom: 2px;">
                <div>• ${nameHtml} <span style="color:#666;">(${parseItemValue(i.value)} | ⚖️ ${i.weight} lbs)</span></div>
                <button onclick="window.deleteInventoryItem(${i.id})" title="Remove Item" style="background: #a94442; color: white; border: none; padding: 1px 5px; cursor: pointer; font-size: 0.7rem; border-radius: 3px;">✕</button>
            </div>
        `;
    }

    let html = `
        <details ${isPartyOpen ? 'open' : ''} ontoggle="window.toggleAccordionState('COMBAT_PARTY_STASH', this.open)" style="margin-bottom: 10px; border: 1px solid var(--border-gold); padding: 8px; border-radius: 4px; background: rgba(0,0,0,0.02);">
            <summary style="cursor: pointer; font-weight: bold; outline: none; display: flex; justify-content: space-between; align-items: center;">
                <span>🔒 Shared Party Inventory (${partyTotalWeight.toFixed(1)} / 
                <input type="number" value="${partyMaxWeight}" onchange="updateMaxWeight('COMBAT_PARTY_STASH', this.value)" style="width: 50px; background: transparent; border: none; border-bottom: 1px solid #777; text-align: center;" title="Max Weight"> lbs)</span>
                <button onclick="window.exportInventoryToParty('COMBAT_PARTY_STASH')" title="Export items to Party page inventory" style="background: #b89855; color: white; border: none; padding: 2px 6px; cursor: pointer; font-size: 0.7rem; border-radius: 3px;">📤 Export</button>
            </summary>
            ${partyIsEncumbered ? '<div style="color: #d9534f; font-weight: bold; font-size: 0.8rem; margin: 4px 0;">⚠️ MAX ENCUMBERANCE</div>' : ''}
            <div style="margin-top: 6px; font-size: 0.85rem;">
                ${partyStashItems.length > 0 ? partyStashHtml : '<em style="color:#666; font-size:0.8rem;">Empty stash</em>'}
            </div>
        </details>
    `;

    if (players.length > 0) {
        for (const player of players) {
            const combatOwnerKey = `combat_${player.id}`;
            const playerItems = allItems.filter(i => String(i.owner_name) === combatOwnerKey);
            const playerTotalWeight = playerItems.reduce((sum, i) => sum + parseFloat(i.weight || 0), 0);
            const playerMaxWeight = storedWeights[combatOwnerKey] || 150;
            const playerIsEncumbered = playerTotalWeight >= playerMaxWeight;
            const isPlayerOpen = openAccordions[combatOwnerKey] === true;

            let playerItemsHtml = '';
            for (const i of playerItems) {
                const nameHtml = await renderItemNameHtml(i.item_name);
                playerItemsHtml += `
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; border-bottom: 1px dashed rgba(0,0,0,0.1); padding-bottom: 2px;">
                        <div>• ${nameHtml} <span style="color:#666;">(${parseItemValue(i.value)} | ⚖️ ${i.weight} lbs)</span></div>
                        <button onclick="window.deleteInventoryItem(${i.id})" title="Remove Item" style="background: #a94442; color: white; border: none; padding: 1px 5px; cursor: pointer; font-size: 0.7rem; border-radius: 3px;">✕</button>
                    </div>
                `;
            }

            html += `
                <details ${isPlayerOpen ? 'open' : ''} ontoggle="window.toggleAccordionState('${combatOwnerKey}', this.open)" style="margin-bottom: 10px; border: 1px solid var(--border-gold); padding: 8px; border-radius: 4px; background: rgba(0,0,0,0.02);">
                    <summary style="cursor: pointer; font-weight: bold; outline: none; display: flex; justify-content: space-between; align-items: center;">
                        <span>👤 ${player.character_name} (${playerTotalWeight.toFixed(1)} / 
                        <input type="number" value="${playerMaxWeight}" onchange="updateMaxWeight('${combatOwnerKey}', this.value)" style="width: 50px; background: transparent; border: none; border-bottom: 1px solid #777; text-align: center;" title="Max Weight"> lbs)</span>
                        <button onclick="window.exportInventoryToParty('${combatOwnerKey}', '${player.id}', '${player.character_name}')" title="Export items to Party page inventory" style="background: #b89855; color: white; border: none; padding: 2px 6px; cursor: pointer; font-size: 0.7rem; border-radius: 3px;">📤 Export</button>
                    </summary>
                    ${playerIsEncumbered ? '<div style="color: #d9534f; font-weight: bold; font-size: 0.8rem; margin: 4px 0;">⚠️ MAX ENCUMBERANCE</div>' : ''}
                    <div style="margin-top: 6px; font-size: 0.85rem;">
                        ${playerItems.length > 0 ? playerItemsHtml : '<em style="color:#666; font-size:0.8rem;">Empty inventory</em>'}
                    </div>
                </details>
            `;
        }
    }

    invContainer.innerHTML = html;
}

async function claimEntireMonsterLoot(monsterName) {
    const selectEl = document.getElementById(`claim-all-select-${CSS.escape(monsterName)}`);
    const targetId = selectEl ? selectEl.value : null;

    if (!targetId) {
        alert("Please select a character or the Party Stash to receive this monster's loot.");
        return;
    }

    const { data: monsterItems } = await supabase.from('combat_loot').select('*').eq('monster_name', monsterName).is('looted_by', null);
    if (!monsterItems || monsterItems.length === 0) return;

    const actualOwnerId = targetId;

    const inventoryInserts = monsterItems.map(item => ({
        owner_name: actualOwnerId,
        item_name: item.item_name,
        item_type: item.item_type,
        value: parseItemValue(item.value),
        weight: item.weight,
        description: item.description
    }));

    const { error: invErr } = await supabase.from('character_inventory').insert(inventoryInserts);
    if (invErr) {
        alert("Inventory error: " + invErr.message);
        return;
    }

    await supabase.from('combat_loot').delete().eq('monster_name', monsterName);
    await loadAndRenderCombatLoot();
}

async function exportInventoryToParty(ownerId, actualPartyPlayerId = '', characterName = '') {
    const { data: items, error: fetchErr } = await supabase.from('character_inventory').select('*').eq('owner_name', ownerId);
    if (fetchErr) {
        alert("Error fetching items to export: " + fetchErr.message);
        return;
    }

    if (!items || items.length === 0) {
        alert("No items found to export.");
        return;
    }

    if (ownerId === 'COMBAT_PARTY_STASH') {
        const partyStashInserts = items.map(i => ({
            owner_name: 'PARTY_STASH',
            item_name: i.item_name,
            item_type: i.item_type || 'General',
            value: parseItemValue(i.value),
            weight: i.weight || 0,
            description: i.description || 'Exported from Combat Party Stash'
        }));

        const { error: insertErr } = await supabase.from('character_inventory').insert(partyStashInserts);
        if (insertErr) {
            alert("Error exporting party stash: " + insertErr.message);
            return;
        }

        const { error: deleteErr } = await supabase.from('character_inventory').delete().eq('owner_name', 'COMBAT_PARTY_STASH');
        if (deleteErr) {
            alert("Error clearing combat stash: " + deleteErr.message);
            return;
        }

        alert("Combat Party Stash successfully exported to the Party Page!");
        await loadAndRenderCombatLoot();
        return;
    }

    // Export individual character combat inventory to their actual party page profile inventory (`actualPartyPlayerId`)
    const charInventoryInserts = items.map(i => ({
        owner_name: actualPartyPlayerId,
        item_name: i.item_name,
        item_type: i.item_type || 'General',
        value: parseItemValue(i.value),
        weight: i.weight || 0,
        description: i.description || `Exported from combat inventory`
    }));

    const { error: insertErr } = await supabase.from('character_inventory').insert(charInventoryInserts);
    if (insertErr) {
        alert("Error exporting character inventory: " + insertErr.message);
        return;
    }

    const { error: deleteErr } = await supabase.from('character_inventory').delete().eq('owner_name', ownerId);
    if (deleteErr) {
        alert("Error clearing combat inventory: " + deleteErr.message);
        return;
    }

    alert(`${characterName}'s combat inventory successfully exported to their Party page profile!`);
    await loadAndRenderCombatLoot();
}

async function clearAllCombatLoot() {
    if (!confirm("Are you sure you want to clear all unclaimed combat loot drops?")) return;
    
    const { error } = await supabase.from('combat_loot').delete().is('looted_by', null);
    if (error) {
        alert("Error clearing loot: " + error.message);
        return;
    }
    await loadAndRenderCombatLoot();
}

async function deleteInventoryItem(itemId) {
    const { error } = await supabase.from('character_inventory').delete().eq('id', itemId);
    if (error) {
        alert("Error deleting item: " + error.message);
        return;
    }
    await loadAndRenderCombatLoot();
}

function updateMaxWeight(entityId, val) {
    const storedWeights = JSON.parse(localStorage.getItem('entityMaxWeights') || '{}');
    storedWeights[entityId] = parseFloat(val) || 0;
    localStorage.setItem('entityMaxWeights', JSON.stringify(storedWeights));
    loadAndRenderCombatLoot();
}