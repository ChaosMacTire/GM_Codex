/**
 * Stores Logic & Dynamic Stock Generation (Supabase Version)
 */

import { supabaseClient as supabase } from '../supabaseClient.js';

const STORES = [
    { id: 'general', name: 'General Stores / Trading Posts', desc: 'The ultimate one-stop shop for survival needs, selling backpacks, bedrolls, rations, torches, and standard rope.' },
    { id: 'blacksmith', name: 'Blacksmiths & Armorers', desc: 'Where adventurers go to repair dented plate mail, buy martial weapons (like greatswords), or sharpen blades.' },
    { id: 'stables', name: 'Stables', desc: 'Crucial for purchasing mounts (horses, mastiffs), feed, and saddles or barding for travel.' },
    { id: 'tinkers', name: 'Tinkers & Toolmakers', desc: 'Sellers of artisan’s tools, grappling hooks, and clever, clockwork gadgets.' },
    { id: 'apothecaries', name: 'Apothecaries & Herbalists', desc: 'The main source for healing potions, anti-toxins, and the rare alchemist’s fire or acid.' },
    { id: 'bowyers', name: 'Bowyers & Fletchers', desc: 'Essential for rangers and rogues who need shortbows, longbows, or specialized arrowheads and fletching.' },
    { id: 'scribes', name: 'Scribes & Bookmakers', desc: 'For wizards seeking spellbooks, blank parchment, and ink, or anyone looking to decode ancient texts.' },
    { id: 'tanners', name: 'Tanners & Leatherworkers', desc: 'The place to buy light and medium armors (studded leather, hide) and custom map cases.' },
    { id: 'magic', name: 'Magic Item Shops (Purveyors of the Arcane)', desc: 'Boutiques dealing in wands, wondrous items, and spell scrolls, usually heavily guarded and expensive.' },
    { id: 'jewelers', name: 'Jewelers & Gemcutters', desc: 'Vital for characters looking to sell raw loot or purchase the valuable gems required for high-level spells (like Heroes\' Feast).' },
    { id: 'smugglers', name: 'Smugglers\' Dens', desc: 'Hidden merchants selling poisons, stolen goods, and black-market magic items.' },
    { id: 'pawn', name: 'Pawn Shops', desc: 'Shady establishments that offer bad exchange rates for your party\'s odd loot, but might occasionally have a hidden treasure.' }
];

let cachedItems = [];
let currentStore = null;
let partyMembers = [];
let activeCampaignId = null;

// NEW: Smart currency formatter that handles direct Gold or Copper conversions safely
const formatItemValue = (item) => {
    let totalCopper = 0;

    // Convert explicit GP from the database into copper for standardized math
    if (item.value_gp !== undefined && item.value_gp !== null) {
        totalCopper = Number(item.value_gp) * 100;
    } 
    // Otherwise, use standard 5e copper values
    else if (item.value !== undefined && item.value !== null) {
        totalCopper = Number(item.value);
    } 
    // Fallbacks for magic items that lack standard prices
    else {
        const r = (item.rarity || 'common').toLowerCase();
        if (r.includes('uncommon')) return '100 gp';
        if (r.includes('rare')) return '500 gp';
        if (r.includes('very rare')) return '5,000 gp';
        if (r.includes('legendary')) return '25,000 gp';
        return '10 gp';
    }

    // Now format the total copper back into the correct display tier
    if (totalCopper === 0) return '0 gp';
    if (totalCopper < 10) return Math.round(totalCopper) + ' cp';
    if (totalCopper < 100) {
        const sp = totalCopper / 10;
        return (sp % 1 === 0 ? sp : sp.toFixed(1)) + ' sp';
    }
    
    const gp = totalCopper / 100;
    return gp.toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' gp';
};

document.addEventListener('DOMContentLoaded', async () => {
    activeCampaignId = sessionStorage.getItem('active_campaign_id');
    
    await fetchMasterItems();
    await fetchPartyMembers();
    
    const savedStoreKey = activeCampaignId ? `currentStoreId_${activeCampaignId}` : 'currentStoreId';
    const savedStoreId = localStorage.getItem(savedStoreKey) || STORES[0].id;
    currentStore = STORES.find(s => s.id === savedStoreId) || STORES[0];
    
    renderStoreSidebar();
    await renderStoreView();
});

async function getGmUserId() {
    const { data: { user } } = await supabase.auth.getUser();
    return user ? user.id : null;
}

async function fetchPartyMembers() {
    activeCampaignId = sessionStorage.getItem('active_campaign_id');
    const gmId = await getGmUserId();
    if (!gmId) return;
    
    let query = supabase.from('party').select('id, character_name').eq('gm_user_id', gmId);
    if (activeCampaignId) {
        query = query.eq('campaign_id', activeCampaignId);
    }
    
    const { data } = await query;
    partyMembers = data || [];
}

async function fetchMasterItems() {
    try {
        const { data, error } = await supabase.from('items').select('*');
        if (error) throw error;
        cachedItems = data || [];
    } catch (e) {
        console.error("Error loading master items for stores:", e);
    }
}

function renderStoreSidebar() {
    const listEl = document.getElementById('storeList');
    if (!listEl) return;

    listEl.innerHTML = STORES.map(store => `
        <button class="store-btn ${currentStore && currentStore.id === store.id ? 'active' : ''}" onclick="window.selectStore('${store.id}')">
            ${store.name}
        </button>
    `).join('');
}

window.selectStore = async (storeId) => {
    activeCampaignId = sessionStorage.getItem('active_campaign_id');
    currentStore = STORES.find(s => s.id === storeId);
    
    const savedStoreKey = activeCampaignId ? `currentStoreId_${activeCampaignId}` : 'currentStoreId';
    localStorage.setItem(savedStoreKey, storeId);
    
    renderStoreSidebar();
    await renderStoreView();
};

async function renderStoreView() {
    const displayEl = document.getElementById('storeDisplay');
    if (!displayEl || !currentStore) return;

    activeCampaignId = sessionStorage.getItem('active_campaign_id');

    displayEl.innerHTML = `
        <h2 style="margin-top:0; color:#5a0f0f; border-bottom:2px solid var(--border-gold); padding-bottom:10px;">${currentStore.name}</h2>
        <p style="color:#555; font-style:italic; font-size:0.95rem; margin-bottom:20px;">${currentStore.desc}</p>
        
        <div style="display:flex; gap:10px; margin-bottom:20px;">
            <button onclick="window.generateStoreInventory('${currentStore.id}')" class="btn-primary" style="padding:8px 16px; cursor:pointer; background:#b89855; color:white; border:none; border-radius:3px; font-weight:bold;">✨ Generate New Stock</button>
            <button onclick="window.clearStoreInventory('${currentStore.id}')" style="padding:8px 16px; cursor:pointer; background:#a94442; color:white; border:none; border-radius:3px; font-weight:bold;">🗑️ Clear Stock</button>
        </div>

        <div id="store-inventory-results">
            <em style="color:#666;">Loading store inventory...</em>
        </div>
    `;

    try {
        let query = supabase
            .from('store_inventories')
            .select('inventory')
            .eq('store_id', currentStore.id);

        if (activeCampaignId) {
            query = query.eq('campaign_id', activeCampaignId);
        }

        const { data } = await query.maybeSingle();

        const resultsContainer = document.getElementById('store-inventory-results');
        if (data && data.inventory && data.inventory.length > 0) {
            resultsContainer.innerHTML = renderStoreInventoryHTML(data.inventory);
        } else {
            resultsContainer.innerHTML = '<em style="color:#666;">No current stock available. Click generate to stock this store.</em>';
        }
    } catch (e) {
        const resultsContainer = document.getElementById('store-inventory-results');
        if (resultsContainer) {
            resultsContainer.innerHTML = '<em style="color:#666;">No current stock available. Click generate to stock this store.</em>';
        }
    }
}

function getRarityFromItem(item) {
    const r = (item.rarity || 'common').toLowerCase();
    if (r.includes('uncommon')) return 'uncommon';
    if (r.includes('very rare')) return 'very rare';
    if (r.includes('rare')) return 'rare';
    if (r.includes('legendary')) return 'legendary';
    if (r.includes('artifact')) return 'artifact';
    return 'common';
}

function rollRarity() {
    const roll = Math.random() * 100;
    if (roll < 60) return 'common';
    if (roll < 90) return 'uncommon';
    if (roll < 98) return 'rare';
    if (roll < 99.85) return 'very rare';
    if (roll < 99.99) return 'legendary';
    return 'artifact';
}

window.generateStoreInventory = async (storeId) => {
    activeCampaignId = sessionStorage.getItem('active_campaign_id');
    const resultsContainer = document.getElementById('store-inventory-results');
    if (!resultsContainer || cachedItems.length === 0) {
        alert("No items available in database to stock store.");
        return;
    }

    const lowerId = storeId.toLowerCase();

    // STRICT FILTERING: Stops bleed-over by using exact D&D 5e item codes and strict word boundaries
    let pool = cachedItems.filter(item => {
        // PERMA-BAN: Character Creation starting packages and weird variants
        const rawJson = JSON.stringify(item).toLowerCase();
        if (rawJson.includes("during character creation") || rawJson.includes("starting equipment")) {
            return false;
        }

        const type = (item.item_type || item.type || '').toLowerCase().trim();
        const name = (item.name || '').toLowerCase().trim();
        
        // Helper to match exact whole words (prevents "ring" from matching "herring")
        const isMatch = (str, word) => new RegExp(`\\b${word}\\b`, 'i').test(str);

        if (lowerId === 'general') {
            return type === 'g' || type === 'adventuring gear';
        }
        if (lowerId === 'blacksmith') {
            return ['m', 'r', 'ha', 'ma', 's', 'weapon', 'heavy armor', 'medium armor', 'shield'].includes(type) && !rawJson.includes('magic weapon');
        }
        if (lowerId === 'stables') {
            return ['mnt', 'veh', 'tach', 'mount', 'vehicle'].includes(type) || isMatch(name, 'saddle') || isMatch(name, 'barding');
        }
        if (lowerId === 'tinkers') {
            return ['t', 'at', 'tool', 'artisan tool'].includes(type) || isMatch(name, 'kit');
        }
        if (lowerId === 'apothecaries') {
            return type === 'p' || type === 'potion' || isMatch(name, 'acid') || isMatch(name, 'alchemist') || isMatch(name, 'antitoxin') || isMatch(name, 'poison') || isMatch(name, 'healer');
        }
        if (lowerId === 'bowyers') {
            return type === 'a' || type === 'ammunition' || isMatch(name, 'bow') || isMatch(name, 'crossbow') || isMatch(name, 'arrow') || isMatch(name, 'bolt') || isMatch(name, 'quiver') || isMatch(name, 'blowgun');
        }
        if (lowerId === 'scribes') {
            return type === 'sc' || type === 'scroll' || isMatch(name, 'book') || isMatch(name, 'ink') || isMatch(name, 'parchment') || isMatch(name, 'paper') || isMatch(name, 'pen');
        }
        if (lowerId === 'tanners') {
            return ['la', 'light armor'].includes(type) || isMatch(name, 'leather') || isMatch(name, 'hide') || isMatch(name, 'whip') || isMatch(name, 'net') || isMatch(name, 'pouch');
        }
        if (lowerId === 'magic') {
            return ['w', 'rg', 'st', 'wd', 'rd', 'wondrous item', 'ring', 'staff', 'wand', 'rod'].includes(type) || (item.rarity && item.rarity.toLowerCase() !== 'common' && item.rarity.toLowerCase() !== 'none');
        }
        if (lowerId === 'jewelers') {
            return type === '$' || type === 'tg' || type === 'treasure' || type === 'trade good' || isMatch(name, 'gem') || isMatch(name, 'diamond') || isMatch(name, 'ruby') || isMatch(name, 'pearl') || isMatch(name, 'sapphire') || isMatch(name, 'emerald') || isMatch(name, 'ring') || isMatch(name, 'amulet');
        }
        if (lowerId === 'smugglers') {
            return isMatch(name, 'poison') || isMatch(name, 'thieves') || isMatch(name, 'forgery') || isMatch(name, 'disguise') || isMatch(name, 'crowbar') || isMatch(name, 'caltrops') || isMatch(name, 'ball bearings');
        }
        if (lowerId === 'pawn') {
            return true;
        }
        return false;
    });

    if (pool.length === 0) {
        pool = cachedItems; // Fallback so shops don't break entirely if DB lacks specific items
    }

    const count = Math.floor(Math.random() * 7) + 6;
    const selected = [];

    // Guarantee healing potions in apothecaries
    if (lowerId === 'apothecaries') {
        const healingPotions = cachedItems.filter(i => (i.name || '').toLowerCase().includes('potion of healing'));
        for (let i = 0; i < 4; i++) {
            if (healingPotions.length > 0) {
                const hpItem = healingPotions[Math.floor(Math.random() * healingPotions.length)];
                selected.push(hpItem);
            }
        }
    }

    for (let i = selected.length; i < count; i++) {
        const targetRarity = rollRarity();
        let matchingRarityItems = pool.filter(item => getRarityFromItem(item) === targetRarity);
        
        if (matchingRarityItems.length === 0) {
            matchingRarityItems = pool;
        }
        
        const randomItem = matchingRarityItems[Math.floor(Math.random() * matchingRarityItems.length)];
        if (randomItem && !selected.includes(randomItem)) {
            selected.push(randomItem);
        } else if (pool.length > 0) {
            selected.push(pool[Math.floor(Math.random() * pool.length)]);
        }
    }

    const insertPayload = { 
        store_id: storeId, 
        inventory: selected, 
        updated_at: new Date().toISOString() 
    };
    
    // First, clear old stock to bypass strict Supabase conflict constraints
    let deleteQuery = supabase.from('store_inventories').delete().eq('store_id', storeId);
    
    if (activeCampaignId) {
        insertPayload.campaign_id = activeCampaignId;
        deleteQuery = deleteQuery.eq('campaign_id', activeCampaignId);
    }
    
    await deleteQuery;

    // Second, insert new stock cleanly
    const { error } = await supabase.from('store_inventories').insert([insertPayload]);

    if (error) {
        alert("Error saving store stock to database: " + error.message);
        return;
    }

    resultsContainer.innerHTML = renderStoreInventoryHTML(selected);
};

window.clearStoreInventory = async (storeId) => {
    activeCampaignId = sessionStorage.getItem('active_campaign_id');
    
    let query = supabase
        .from('store_inventories')
        .delete()
        .eq('store_id', storeId);

    if (activeCampaignId) {
        query = query.eq('campaign_id', activeCampaignId);
    }

    const { error } = await query;

    if (error) {
        alert("Error clearing store stock: " + error.message);
        return;
    }

    const resultsContainer = document.getElementById('store-inventory-results');
    if (resultsContainer) {
        resultsContainer.innerHTML = '<em style="color:#666;">Stock cleared. Click generate to create new items.</em>';
    }
};

function renderStoreInventoryHTML(items) {
    return `
        <h4 style="margin-bottom:10px; color:#333;">Current Stock (${items.length} items available):</h4>
        <div style="display:flex; flex-direction:column; gap:6px;">
            ${items.map(item => {
                const formattedValue = formatItemValue(item);
                
                return `
                <div class="store-item-card">
                    <div>
                        <strong class="store-item-name" onclick="window.jumpToItem('${item.name.replace(/'/g, "\\'")}')">${item.name}</strong> 
                        <span style="color:#666; font-size:0.85rem;">(${item.rarity || 'Common'} | 💰 ${formattedValue} | ⚖️ ${item.weight || 0} lbs)</span>
                    </div>
                    <button onclick="window.sendItemToPartyStash('${item.name.replace(/'/g, "\\'")}', '${item.item_type || 'General'}', '${formattedValue}', ${item.weight || 0})" style="background:#2e7d32; color:white; border:none; padding:4px 8px; cursor:pointer; font-size:0.75rem; border-radius:3px;">🛒 Buy to Party Stash</button>
                </div>
            `;}).join('')}
        </div>
    `;
}

window.jumpToItem = (itemName) => {
    localStorage.setItem('lastSelectedItem', itemName);
    window.location.href = 'items.html';
};

window.sendItemToPartyStash = async (itemName, itemType, itemValueStr, itemWeight) => {
    const newItem = {
        owner_name: 'PARTY_STASH',
        item_name: itemName,
        item_type: itemType,
        value: itemValueStr, 
        weight: itemWeight,
        description: `Purchased from ${currentStore ? currentStore.name : 'Store'}`
    };

    const { error } = await supabase.from('character_inventory').insert([newItem]);
    if (error) {
        alert("Error adding item to party stash: " + error.message);
        return;
    }

    alert(`Successfully purchased ${itemName} and added it to the Shared Party Stash!`);
};