/**
 * Quests & Guild Board Logic with Supabase Items Table Validation, Rounded Gold Rewards, Clickable Rarity-Tiered Items, and Level-Gated Rank-Up Quests
 */

import { supabaseClient as supabase } from '../supabaseClient.js';

let allQuests = [];
let allPartyMembers = [];
let selectedRank = 'F';
let selectedType = 'Any';
let cachedItemPool = null;
let activeCampaignId = null;

const VOTING_DURATION_SECONDS = 900;

const rankConfig = {
    'F': { count: 6, nextRank: 'E', minLevel: 3, avgXp: 540, minCr: 0, maxCr: 0.5, maxGold: 500, itemChance: 0.4, rarities: { common: 0.74, uncommon: 0.25, rare: 0.01, veryRare: 0, legendary: 0, artifact: 0 } },
    'E': { count: 7, nextRank: 'D', minLevel: 6, avgXp: 2900, minCr: 1, maxCr: 3, maxGold: 5000, itemChance: 0.5, rarities: { common: 0.45, uncommon: 0.45, rare: 0.10, veryRare: 0, legendary: 0, artifact: 0 } },
    'D': { count: 9, nextRank: 'C', minLevel: 10, avgXp: 4555, minCr: 4, maxCr: 6, maxGold: 20000, itemChance: 0.6, rarities: { common: 0.20, uncommon: 0.40, rare: 0.35, veryRare: 0.05, legendary: 0, artifact: 0 } },
    'C': { count: 11, nextRank: 'B', minLevel: 13, avgXp: 5090, minCr: 7, maxCr: 9, maxGold: 75000, itemChance: 0.7, rarities: { common: 0.10, uncommon: 0.25, rare: 0.45, veryRare: 0.18, legendary: 0.02, artifact: 0 } },
    'B': { count: 13, nextRank: 'A', minLevel: 16, avgXp: 5769, minCr: 10, maxCr: 12, maxGold: 200000, itemChance: 0.8, rarities: { common: 0.05, uncommon: 0.15, rare: 0.40, veryRare: 0.32, legendary: 0.08, artifact: 0 } },
    'A': { count: 15, nextRank: 'S', minLevel: 18, avgXp: 7333, minCr: 13, maxCr: 16, maxGold: 500000, itemChance: 0.9, rarities: { common: 0, uncommon: 0.05, rare: 0.25, veryRare: 0.45, legendary: 0.23, artifact: 0.02 } },
    'S': { count: 1, nextRank: 'SS', minLevel: 19, avgXp: 50000, minCr: 17, maxCr: 20, maxGold: 1500000, itemChance: 1.0, rarities: { common: 0, uncommon: 0, rare: 0.10, veryRare: 0.40, legendary: 0.42, artifact: 0.08 } },
    'SS': { count: 1, nextRank: null, minLevel: 20, avgXp: 100000, minCr: 21, maxCr: 30, maxGold: 0, itemChance: 1.0, rarities: { common: 0, uncommon: 0, rare: 0, veryRare: 0, legendary: 0.50, artifact: 0.50 } }
};

document.addEventListener('DOMContentLoaded', async () => {
    activeCampaignId = sessionStorage.getItem('active_campaign_id');
    await loadGmProfile();
    await fetchPartyMembers();
    await fetchQuests();
    await renderVotingToggle();
    setupGmRealtimeListeners();
});

async function getGmUserId() {
    const { data: { user } } = await supabase.auth.getUser();
    return user ? user.id : null;
}

async function fetchPartyMembers() {
    const gmId = await getGmUserId();
    if (!gmId) return;
    activeCampaignId = sessionStorage.getItem('active_campaign_id');
    
    let query = supabase.from('party').select('id, character_name, level, guild_rank').eq('gm_user_id', gmId);
    if (activeCampaignId) {
        query = query.eq('campaign_id', activeCampaignId);
    }
    
    const { data } = await query;
    allPartyMembers = data || [];
}

async function fetchQuests() {
    try {
        const gmId = await getGmUserId();
        if (!gmId) return;
        activeCampaignId = sessionStorage.getItem('active_campaign_id');

        let query = supabase
            .from('quests')
            .select('*')
            .eq('gm_user_id', gmId);

        if (activeCampaignId) {
            query = query.eq('campaign_id', activeCampaignId);
        }

        const { data, error } = await query.order('id', { ascending: false });

        if (error) throw error;
        allQuests = data || [];
        renderQuests();
    } catch (e) {
        console.error("Error fetching quests:", e);
    }
}

async function renderVotingToggle() {
    const gmId = await getGmUserId();
    if (!gmId) return;
    activeCampaignId = sessionStorage.getItem('active_campaign_id');

    let query = supabase.from('gm_settings').select('value').eq('key', 'voting_enabled').eq('gm_user_id', gmId);
    if (activeCampaignId) {
        query = query.eq('campaign_id', activeCampaignId);
    }
    let { data } = await query.maybeSingle();
    let isEnabled = data ? data.value === 'true' : false;

    let container = document.getElementById('gm-voting-control-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'gm-voting-control-container';
        container.style.cssText = 'margin-bottom: 20px; display: flex; align-items: center; gap: 12px; background: #fffbf0; border: 1px solid #d3c4a9; padding: 12px 15px; border-radius: 4px; box-shadow: 0 2px 5px rgba(0,0,0,0.05);';
        
        const questHeader = document.querySelector('h2, h3, .quest-header-area') || document.body.firstChild;
        if (questHeader && questHeader.parentNode) {
            questHeader.parentNode.insertBefore(container, questHeader);
        } else {
            document.body.prepend(container);
        }
    }

    container.innerHTML = `
        <span style="font-weight: bold; font-size: 0.9rem; color: #5a0f0f;">🏰 Player Bounty Board Voting:</span>
        <button onclick="window.toggleGmVoting(${!isEnabled})" style="background: ${isEnabled ? '#2e7d32' : '#a94442'}; color: white; border: none; padding: 6px 14px; cursor: pointer; border-radius: 4px; font-weight: bold; font-size: 0.85rem; box-shadow: 0 2px 4px rgba(0,0,0,0.2);">
            ${isEnabled ? '🟢 Voting ACTIVE (Click to Close)' : '🔴 Voting CLOSED (Click to Open)'}
        </button>
        <span style="font-size: 0.80rem; color: #666; font-style: italic;">(Toggling voting instantly updates players and triggers page refreshes)</span>
    `;
}

window.toggleGmVoting = async (newState) => {
    const gmId = await getGmUserId();
    if (!gmId) return;
    activeCampaignId = sessionStorage.getItem('active_campaign_id');

    const valStr = newState ? 'true' : 'false';
    const settingsPayload = [
        { key: 'voting_enabled', value: valStr, gm_user_id: gmId, campaign_id: activeCampaignId },
        { key: 'voting_time_remaining', value: newState ? VOTING_DURATION_SECONDS : 0, gm_user_id: gmId, campaign_id: activeCampaignId }
    ];

    const { error } = await supabase.from('gm_settings').upsert(settingsPayload, { onConflict: 'key,gm_user_id,campaign_id' });
    
    if (error) {
        alert("Error updating voting state: " + error.message);
        return;
    }

    if (newState) {
        let delQuery = supabase.from('quest_votes').delete().eq('gm_user_id', gmId);
        if (activeCampaignId) delQuery = delQuery.eq('campaign_id', activeCampaignId);
        await delQuery;
        alert("Bounty board voting has been OPENED for players (15 min timer initialized).");
    } else {
        alert("Bounty board voting has been CLOSED.");
    }

    await supabase.channel('campaign_room_' + gmId).send({
        type: 'broadcast',
        event: 'voting_changed',
        payload: { state: newState }
    });

    renderVotingToggle();
    window.location.reload();
};

function formatCurrencyValue(v) {
    if (v === undefined || v === null || v === '') return '—';
    const totalCopper = Number(v);
    if (isNaN(totalCopper) || totalCopper <= 0) return '0 gp';
    
    const gp = Math.ceil(totalCopper / 100);
    return gp.toLocaleString('en-US') + ' gp';
}

function parseItemValueToNumber(valueInput) {
    if (valueInput === undefined || valueInput === null) return 0;
    if (typeof valueInput === 'number') return valueInput >= 0 ? valueInput : 0;
    const str = String(valueInput).toLowerCase().trim();
    let multiplier = 1;
    if (str.includes('cp')) multiplier = 0.01;
    else if (str.includes('sp')) multiplier = 0.1;
    else if (str.includes('ep')) multiplier = 0.5;
    else if (str.includes('gp') || str.includes('gold')) multiplier = 1;
    else if (str.includes('pp')) multiplier = 10;

    const cleanNum = parseFloat(str.replace(/[^0-9.]/g, '')) || 0;
    return cleanNum * multiplier * 100;
}

window.setSelectedItem = (name) => {
    localStorage.setItem('lastSelectedItem', name);
};

window.selectRank = (rank) => {
    selectedRank = rank;
    document.querySelectorAll('.rank-btn').forEach(btn => {
        btn.classList.toggle('active', btn.innerText === rank);
    });
};

window.selectType = (type) => {
    selectedType = type;
    document.querySelectorAll('.type-btn').forEach(btn => {
        btn.classList.toggle('active', btn.innerText.includes(type) || (type === 'Any' && btn.innerText.includes('Any')));
    });
};

function renderQuests() {
    const listEl = document.getElementById('questList');
    if (!listEl) return;

    if (allQuests.length === 0) {
        listEl.innerHTML = `<p style="color: #666; font-style: italic;">No quests found on the board. Generate quests above!</p>`;
        return;
    }

    const sortedQuests = [...allQuests].sort((a, b) => {
        const isCustomA = (a.is_custom || !a.template_type) ? 1 : 0;
        const isCustomB = (b.is_custom || !b.template_type) ? 1 : 0;
        if (isCustomA !== isCustomB) return isCustomB - isCustomA;
        return Number(b.id) - Number(a.id);
    });

    listEl.innerHTML = sortedQuests.map(q => {
        let statusBtnClass = 'btn-board';
        const qStatus = String(q.status).toLowerCase();
        if (qStatus === 'active') statusBtnClass = 'btn-active';

        let assignedNames = [];
        if (q.assigned_roster && Array.isArray(q.assigned_roster)) {
            assignedNames = q.assigned_roster.map(id => {
                const member = allPartyMembers.find(p => String(p.id) === String(id));
                return member ? member.character_name : null;
            }).filter(Boolean);
        }

        const showClaimButton = qStatus === 'active';
        let rawGold = q.reward_gold !== undefined ? formatCurrencyValue(q.reward_gold) : (q.rewards || "50 gp");
        let rawItem = q.reward_item_data?.name || "";
        
        let cleanRewardText = rawGold;
        if (rawItem && rawItem.trim() !== '') {
            const linkedItemHtml = `<a href="items.html" onclick="window.setSelectedItem('${rawItem.replace(/'/g, "\\'")}')" style="color: inherit; text-decoration: underline; cursor: pointer;">${rawItem}</a>`;
            cleanRewardText = `${rawGold}, ${linkedItemHtml}`;
        }
        const formattedRewards = cleanRewardText.startsWith('Reward:') ? cleanRewardText : `Reward: ${cleanRewardText}`;

        return `
            <div class="quest-card">
                <div class="quest-header">
                    <div style="display: flex; gap: 12px; align-items: center;">
                        <div class="rank-badge">${q.rank || 'F'}</div>
                        <div>
                            <h4 onclick="window.previewPlayerQuest('${q.id}')" style="margin: 0; color: #5a0f0f; font-size: 1.1rem; text-transform: uppercase; letter-spacing: 0.03em; cursor: pointer; text-decoration: underline;" title="Click to preview player view">📜 ${q.title}</h4>
                        </div>
                    </div>
                    <div>
                        <button onclick="window.toggleQuestStatus('${q.id}', '${q.status}')" class="quest-status-btn ${statusBtnClass}">
                            ${qStatus === 'board' ? '📌 Set Active' : '✨ Active Contract'}
                        </button>
                    </div>
                </div>

                <div style="font-size: 0.95rem; color: #333; margin-bottom: 12px; line-height: 1.4; white-space: pre-line;">${q.description || 'No objectives provided.'}</div>
                <div style="font-size: 0.85rem; color: #b89855; margin-bottom: 10px; font-weight: bold; text-transform: uppercase;">${formattedRewards}</div>
                
                ${q.linked_enemy ? `<div style="font-size: 0.85rem; margin-bottom: 10px;"><button onclick="window.spawnBudgetToCombat('${q.linked_enemy.replace(/'/g, "\\'")}', '${q.rank || 'F'}')" style="background: #2e7d32; color: white; border: none; padding: 4px 10px; cursor: pointer; font-size: 0.75rem; border-radius: 3px; font-weight: bold;">⚔️ Spawn ${q.linked_enemy} Group (XP Budget)</button></div>` : ''}
                ${assignedNames.length > 0 ? `<div style="font-size: 0.8rem; color: #666; margin-bottom: 10px;"><strong>Assigned Adventurers:</strong> ${assignedNames.join(', ')}</div>` : ''}
                
                <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px dashed #d3c4a9; padding-top: 10px;">
                    <div>
                        ${showClaimButton ? `<button onclick="window.claimRewardAndComplete('${q.id}')" style="background: #2e7d32; color: white; border: none; padding: 5px 12px; cursor: pointer; font-size: 0.8rem; border-radius: 3px; font-weight: bold;">🎁 Claim Reward & Complete</button>` : ''}
                    </div>
                    <div style="display: flex; gap: 8px;">
                        <button onclick="window.editQuest('${q.id}')" style="background: #b89855; color: white; border: none; padding: 4px 10px; cursor: pointer; font-size: 0.75rem; border-radius: 3px; font-weight: bold;">Edit</button>
                        <button onclick="window.deleteQuest('${q.id}')" style="background: #a94442; color: white; border: none; padding: 4px 10px; cursor: pointer; font-size: 0.75rem; border-radius: 3px; font-weight: bold;">Delete</button>
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

async function loadMasterItemRegistry() {
    if (cachedItemPool) return cachedItemPool;
    try {
        const { data, error } = await supabase.from('items').select('*');
        if (error) throw error;
        cachedItemPool = data || [];
    } catch (e) {
        console.error("Error loading items from Supabase items table:", e);
        cachedItemPool = [];
    }
    return cachedItemPool;
}

function determineItemRarity(raritiesConfig) {
    const roll = Math.random();
    let cumulative = 0;
    
    const mapping = [
        { key: 'common', name: 'common' },
        { key: 'uncommon', name: 'uncommon' },
        { key: 'rare', name: 'rare' },
        { key: 'veryRare', name: 'very rare' },
        { key: 'legendary', name: 'legendary' },
        { key: 'artifact', name: 'artifact' }
    ];

    for (const entry of mapping) {
        cumulative += (raritiesConfig[entry.key] || 0);
        if (roll <= cumulative) {
            return entry.name;
        }
    }
    return 'common';
}

async function getScaledLootItems(rank) {
    const config = rankConfig[rank] || rankConfig['F'];
    if (Math.random() > config.itemChance) {
        return { name: "", type: "", value: "", weight: 0, description: "" };
    }

    let itemCount = 1;
    if ((rank === 'A' || rank === 'S' || rank === 'SS') && Math.random() < 0.4) itemCount = 2;

    const items = await loadMasterItemRegistry();
    if (items.length > 0) {
        const targetRarity = determineItemRarity(config.rarities);

        let eligibleItems = items.filter(i => {
            const r = (i.rarity || '').toLowerCase().trim();
            return r === targetRarity;
        });

        if (eligibleItems.length === 0) {
            eligibleItems = items;
        }

        let chosenNames = [];
        let sampleItem = null;

        for (let i = 0; i < itemCount; i++) {
            const randomItem = eligibleItems[Math.floor(Math.random() * eligibleItems.length)];
            if (randomItem && randomItem.name) {
                chosenNames.push(randomItem.name);
                if (!sampleItem) sampleItem = randomItem;
            }
        }

        if (chosenNames.length > 0) {
            const itemValCp = typeof sampleItem?.value_gp === 'number' ? sampleItem.value_gp * 100 : parseItemValueToNumber(sampleItem?.value || 5000);
            return {
                name: chosenNames.join(', '),
                type: sampleItem?.type || "Equipment",
                value: itemValCp,
                weight: (parseFloat(sampleItem?.weight) || 1.0) * itemCount,
                description: sampleItem?.rarity ? `Rarity: ${sampleItem.rarity}` : "Standard quest reward"
            };
        }
    }

    return { name: "", type: "", value: 5000, weight: 0, description: "" };
}

function parseCR(crVal) {
    if (crVal === undefined || crVal === null) return -1;
    if (typeof crVal === 'string' && (crVal.trim() === '-' || crVal.trim() === '')) return -1;
    if (typeof crVal === 'number') return crVal >= 0 ? crVal : -1;
    if (typeof crVal === 'string') {
        if (crVal.includes('/')) {
            const parts = crVal.split('/');
            const num = parseFloat(parts[0]) / parseFloat(parts[1]);
            return num >= 0 ? num : -1;
        }
        const parsed = parseFloat(crVal);
        return (!isNaN(parsed) && parsed >= 0) ? parsed : -1;
    }
    if (typeof crVal === 'object' && crVal.cr) return parseCR(crVal.cr);
    return -1;
}

async function getRandomMonsterForRank(rank) {
    const config = rankConfig[rank] || rankConfig['F'];
    try {
        const response = await fetch('./data/bestiary/master-bestiary.json');
        if (response.ok) {
            const data = await response.json();
            const allMonsters = data.flatMap(item => item.monster || []);
            const eligible = allMonsters.filter(m => {
                const crNum = parseCR(m.cr);
                const effectiveMinCr = Math.max(config.minCr, 0.125);
                return crNum >= effectiveMinCr && crNum <= config.maxCr;
            });

            if (eligible.length > 0) {
                const chosen = eligible[Math.floor(Math.random() * eligible.length)];
                return chosen.name;
            }
        }
    } catch (e) {
        console.error("Error fetching master bestiary:", e);
    }
    return config.minCr <= 0.5 ? 'Goblin' : 'Veteran';
}

window.generateGuildBoard = async () => {
    const gmId = await getGmUserId();
    if (!gmId) return alert("You must be logged in.");
    activeCampaignId = sessionStorage.getItem('active_campaign_id');

    let statusBanner = document.getElementById('gm-quest-gen-status');
    if (!statusBanner) {
        statusBanner = document.createElement('div');
        statusBanner.id = 'gm-quest-gen-status';
        statusBanner.style.cssText = 'margin-bottom: 15px; padding: 12px 15px; border-radius: 4px; font-weight: bold; font-size: 0.95rem; text-align: center; background: #fffbf0; border: 1px solid #d3c4a9; color: #5a0f0f; box-shadow: 0 2px 5px rgba(0,0,0,0.05);';
        
        const listEl = document.getElementById('questList');
        if (listEl && listEl.parentNode) {
            listEl.parentNode.insertBefore(statusBanner, listEl);
        } else {
            document.body.prepend(statusBanner);
        }
    }
    
    statusBanner.style.background = '#fffbf0';
    statusBanner.style.borderColor = '#d3c4a9';
    statusBanner.style.color = '#5a0f0f';
    statusBanner.innerHTML = `⏳ Quest Generating: Please hold... (Board is live, AI flavor is processing in the background)`;

    const config = rankConfig[selectedRank] || rankConfig['F'];
    const questCount = config.count;
    const typesPool = ['Fetch', 'Delivery', 'Protect/Guard', 'Destroy/Hunt', 'Investigate', 'Negotiation'];
    
    const questDescriptions = {
        'Fetch': "A valuable heirloom has been lost within a treacherous regional ruin. Adventurers must locate and recover the artifact intact.",
        'Delivery': "Transport a high-priority sealed diplomatic pouch across volatile territory to guild agents stationed at the destination.",
        'Protect/Guard': "Escort a merchant caravan through hazardous wilderness paths notorious for ambushes. Ensure all supply wagons survive.",
        'Destroy/Hunt': "A dangerous threat has been terrorizing local farms and travelers. Track down their den, eliminate the target, and clear the area.",
        'Investigate': "Strange disturbances and cryptic symbols have been spotted near local settlements. Survey the area and root out the source.",
        'Negotiation': "Tensions between rival factions threaten regional stability. Adventurers must act as neutral arbiters to broker a peaceful treaty."
    };

    const generated = [];

    const qualifiesForRankUp = config.nextRank && allPartyMembers.some(p => (p.level || 1) >= config.minLevel);

    if (qualifiesForRankUp) {
        generated.push({
            title: `GUILD RANK-UP TRIAL: ADVANCING TO RANK ${config.nextRank}`,
            status: 'Board',
            rank: selectedRank,
            template_type: 'Destroy/Hunt',
            description: `Official Guild Mastery Trial. Prove your party's worth to advance your official Guild Registration from Rank ${selectedRank} to Rank ${config.nextRank}.`,
            ai_flavor: `Official Guild Mastery Trial to advance your party's official Guild Registration from Rank ${selectedRank} to Rank ${config.nextRank}.`,
            rewards: `500 gp, Rank ${config.nextRank} Advancement Seal`,
            reward_gold: 50000,
            reward_item_data: { name: `Rank ${config.nextRank} Advancement Seal`, type: "Document", value: 50000, weight: 0.1, description: `Official certification granting Rank ${config.nextRank} access.` },
            linked_enemy: await getRandomMonsterForRank(selectedRank),
            assigned_roster: [],
            is_custom: false,
            gm_user_id: gmId,
            campaign_id: activeCampaignId
        });
    }

    if (selectedRank === 'SS') {
        generated.push({
            title: `CONTRACT: ACQUISITION: THE GRAND GUILDHALL`,
            status: 'Board',
            rank: 'SS',
            template_type: 'Negotiation',
            description: `Purchase the Guildhall and all that it entails.`,
            ai_flavor: `Purchase the Guildhall and all that it entails.`,
            rewards: `100 gp, Guildhall Deed & Title`,
            reward_gold: 10000,
            reward_item_data: { name: "Guildhall Deed & Title", type: "Document", value: 10000, weight: 0.1, description: "Official deed of ownership." },
            linked_enemy: null,
            assigned_roster: [],
            is_custom: false,
            gm_user_id: gmId,
            campaign_id: activeCampaignId
        });
    } else {
        for (let i = 0; i < questCount; i++) {
            let tType = selectedType;
            if (tType === 'Any') tType = typesPool[Math.floor(Math.random() * typesPool.length)];
            
            const rewardItem = await getScaledLootItems(selectedRank);
            
            const maxGoldLimitGp = config.maxGold > 0 ? config.maxGold : 10000;
            const minGoldLimitGp = Math.max(10, Math.floor(maxGoldLimitGp * 0.2));
            
            const maxGoldLimitCp = maxGoldLimitGp * 100;
            const minGoldLimitCp = minGoldLimitGp * 100;
            
            const rawGoldCp = Math.floor(Math.random() * (maxGoldLimitCp - minGoldLimitCp + 1)) + minGoldLimitCp;
            const goldAmtStr = formatCurrencyValue(rawGoldCp);
            
            const rewardString = rewardItem.name ? `${goldAmtStr}, ${rewardItem.name}` : goldAmtStr;
            const cleanDesc = questDescriptions[tType] || "Complete objectives.";
            const locationName = ['MILLHAVEN', 'GREENHOLLOW', 'OLD OAK', 'RIVERSIDE', 'STORMWALL', 'BLACKWOOD', 'DUSKWATER', 'IRONHOLD'][Math.floor(Math.random()*8)];
            const questTitle = `CONTRACT: ${tType.toUpperCase()}: THE ${locationName} MENACE`;

            let hasEncounter = false;
            const lowerType = tType.toLowerCase();
            if (lowerType.includes('destroy') || lowerType.includes('hunt') || lowerType.includes('protect') || lowerType.includes('guard')) {
                hasEncounter = true;
            } else if (lowerType.includes('negotiation')) {
                hasEncounter = Math.random() < 0.20;
            } else {
                hasEncounter = Math.random() < 0.50;
            }

            const dynamicEnemy = hasEncounter ? await getRandomMonsterForRank(selectedRank) : null;

            generated.push({
                title: questTitle,
                status: 'Board',
                rank: selectedRank,
                template_type: tType,
                description: cleanDesc,
                ai_flavor: cleanDesc, 
                rewards: rewardString,
                reward_gold: rawGoldCp,
                reward_item_data: rewardItem,
                linked_enemy: dynamicEnemy,
                assigned_roster: [],
                is_custom: false,
                gm_user_id: gmId,
                campaign_id: activeCampaignId
            });
        }
    }

    const { data: insertedQuests, error } = await supabase.from('quests').insert(generated).select();
    if (error) {
        statusBanner.style.background = '#f2dede';
        statusBanner.style.borderColor = '#ebccd1';
        statusBanner.style.color = '#a94442';
        statusBanner.innerHTML = `❌ Error generating quests: ${error.message}`;
        return;
    }

    await fetchQuests();

    if (insertedQuests && insertedQuests.length > 0) {
        let completedCount = 0;
        const backgroundPromises = insertedQuests.map(q => {
            let categoryName = "Acquisition Request";
            const lowerType = (q.template_type || '').toLowerCase();
            if (lowerType.includes('fetch')) categoryName = "Acquisition Request";
            else if (lowerType.includes('delivery')) categoryName = "Courier Mandate";
            else if (lowerType.includes('protect') || lowerType.includes('guard')) categoryName = "Security Detail";
            else if (lowerType.includes('destroy') || lowerType.includes('hunt')) categoryName = "Wanted";
            else if (lowerType.includes('investigate')) categoryName = "Reconnaissance & Intel";
            else if (lowerType.includes('negotiation')) categoryName = "Diplomatic Envoy";

            const explicitPrompt = `Write a short, immersive fantasy bounty board contract description for: "${q.title}". Category: ${categoryName}. Base guidelines: ${q.description}. STRICT RULE: Do NOT include any notes, metadata, footer annotations, or extra commentary sections at the bottom. Provide purely the narrative flavor text.`;

            return supabase.functions.invoke('ai-proxy', {
                body: { action: 'bounty-flavor', title: q.title, description: explicitPrompt, category: categoryName }
            }).then(async ({ data, error }) => {
                if (!error && data?.result) {
                    let cleanedResult = data.result;
                    if (cleanedResult.includes("Notes:")) cleanedResult = cleanedResult.split("Notes:")[0].trim();
                    if (cleanedResult.includes("Note:")) cleanedResult = cleanedResult.split("Note:")[0].trim();
                    await supabase.from('quests').update({ ai_flavor: cleanedResult }).eq('id', q.id);
                }
                completedCount++;
            }).catch(e => {
                console.warn("Background AI generation skipped:", e);
                completedCount++;
            });
        });

        await Promise.all(backgroundPromises);
        statusBanner.style.background = '#dff0d8';
        statusBanner.style.borderColor = '#d6e9c6';
        statusBanner.style.color = '#3c763d';
        statusBanner.innerHTML = `✅ Quest Generation Complete! Player portal AI flavor text is ready.`;

        setTimeout(() => {
            if (statusBanner) statusBanner.style.display = 'none';
        }, 6000);
    }
};

window.generatePromotionQuest = async () => {
    const gmId = await getGmUserId();
    if (!gmId) return alert("You must be logged in.");
    activeCampaignId = localStorage.getItem('gm_active_campaign_id') || sessionStorage.getItem('active_campaign_id');

    if (allPartyMembers.length === 0) {
        await fetchPartyMembers();
    }

    const rankOrder = ['F', 'E', 'D', 'C', 'B', 'A', 'S', 'SS'];
    // Determine the party's current guild rank (highest rank among party members, falling back to selectedRank)
    let currentRankIdx = rankOrder.indexOf(selectedRank);
    if (allPartyMembers.length > 0) {
        const indices = allPartyMembers
            .map(p => rankOrder.indexOf((p.guild_rank || 'F').toUpperCase()))
            .filter(i => i >= 0);
        if (indices.length > 0) {
            currentRankIdx = Math.max(...indices);
        }
    }

    const currentRank = rankOrder[currentRankIdx] || 'F';
    const config = rankConfig[currentRank] || rankConfig['F'];

    if (!config.nextRank) {
        alert(`Your party is already at the highest Guild Rank (Rank ${currentRank})!`);
        return;
    }

    const nextRank = config.nextRank;
    const rewardGoldGp = Math.max(500, Math.floor((config.maxGold || 1000) * 0.5));
    const rewardGoldCp = rewardGoldGp * 100;
    const enemy = await getRandomMonsterForRank(currentRank);

    const promoQuest = {
        title: `GUILD RANK-UP TRIAL: ADVANCING TO RANK ${nextRank}`,
        status: 'Board',
        rank: currentRank,
        template_type: 'Destroy/Hunt',
        description: `Official Guild Mastery Trial. Prove your party's worth to advance your official Guild Registration from Rank ${currentRank} to Rank ${nextRank}.`,
        ai_flavor: `Official Guild Mastery Trial to advance your party's official Guild Registration from Rank ${currentRank} to Rank ${nextRank}.`,
        rewards: `${formatCurrencyValue(rewardGoldCp)}, Rank ${nextRank} Advancement Seal`,
        reward_gold: rewardGoldCp,
        reward_item_data: {
            name: `Rank ${nextRank} Advancement Seal`,
            type: "Document",
            value: rewardGoldCp,
            weight: 0.1,
            description: `Official certification granting Rank ${nextRank} access.`
        },
        linked_enemy: enemy,
        assigned_roster: allPartyMembers.map(p => String(p.id)),
        is_custom: false,
        gm_user_id: gmId,
        campaign_id: activeCampaignId
    };

    const { error } = await supabase.from('quests').insert([promoQuest]);
    if (error) {
        alert("Error generating promotion quest: " + error.message);
        return;
    }

    await fetchQuests();
    alert(`Promotion Quest generated: Rank ${currentRank} → Rank ${nextRank}!`);
};

window.clearQuestBoard = async () => {
    const gmId = await getGmUserId();
    if (!gmId) return;
    activeCampaignId = sessionStorage.getItem('active_campaign_id');

    let query = supabase.from('quests').delete().eq('status', 'Board').eq('gm_user_id', gmId);
    if (activeCampaignId) {
        query = query.eq('campaign_id', activeCampaignId);
    }
    const { error } = await query;
    if (error) {
        console.error("Error clearing board:", error.message);
        return;
    }
    await fetchQuests();
    window.location.reload();
};

window.toggleQuestStatus = async (id, currentStatus) => {
    const gmId = await getGmUserId();
    if (!gmId) return;
    activeCampaignId = sessionStorage.getItem('active_campaign_id');

    const s = String(currentStatus).toLowerCase();
    if (s === 'board') {
        const activeExisting = allQuests.find(q => String(q.status).toLowerCase() === 'active');
        if (activeExisting) {
            alert(`You already have an active quest ("${activeExisting.title}"). Only 1 quest can be active at a time!`);
            return;
        }
    }

    const nextStatus = s === 'board' ? 'Active' : 'Board';
    let query = supabase.from('quests').update({ status: nextStatus }).eq('id', id).eq('gm_user_id', gmId);
    if (activeCampaignId) {
        query = query.eq('campaign_id', activeCampaignId);
    }
    const { error } = await query;
    if (error) {
        console.error("Error updating quest status:", error.message);
        return;
    }
    await fetchQuests();
};

window.claimRewardAndComplete = async (id) => {
    const gmId = await getGmUserId();
    if (!gmId) return;
    activeCampaignId = sessionStorage.getItem('active_campaign_id');

    const targetQuest = allQuests.find(q => String(q.id) === String(id));
    if (!targetQuest) return;

    const rewardData = targetQuest.reward_item_data || { name: targetQuest.rewards || "Bounty Reward", type: "Gear", value: 5000, weight: 1.0 };
    
    if (rewardData.name && rewardData.name.trim() !== '') {
        try {
            await supabase.from('character_inventory').insert([{
                owner_name: 'PARTY_STASH',
                item_name: rewardData.name || "Quest Reward",
                item_type: rewardData.type || "Equipment",
                value: rewardData.value !== undefined ? rewardData.value : parseItemValueToNumber(targetQuest.reward_gold || 5000),
                weight: parseFloat(rewardData.weight) || 1.0,
                description: `Quest Reward: ${targetQuest.title}`,
                gm_user_id: gmId,
                campaign_id: activeCampaignId
            }]);
        } catch (err) {
            console.error("Error pushing item to shared inventory:", err);
            return;
        }
    }

    let delQuery = supabase.from('quests').delete().eq('id', id).eq('gm_user_id', gmId);
    if (activeCampaignId) delQuery = delQuery.eq('campaign_id', activeCampaignId);
    const { error } = await delQuery;
    if (error) {
        console.error("Error removing completed quest:", error.message);
        return;
    }
    await fetchQuests();
};

window.spawnBudgetToCombat = async (enemyEntry, rank) => {
    if (!enemyEntry || !enemyEntry.trim()) return;
    activeCampaignId = sessionStorage.getItem('active_campaign_id');
    const combatStateKey = activeCampaignId ? `combatTrackerState_${activeCampaignId}` : 'combatTrackerState';

    let tState = JSON.parse(localStorage.getItem(combatStateKey)) || { round: 1, turn: 0, combatants: [], spells: [] };
    let spawnedTotal = 0;
    const enemyGroups = enemyEntry.split(';');

    for (let group of enemyGroups) {
        group = group.trim();
        if (!group) continue;
        let hp = 15, ac = 12;
        let enemyName = group;
        let customSpawnCount = null;

        if (group.includes('x ')) {
            const parts = group.split('x ');
            const parsedNum = parseInt(parts[0], 10);
            if (!isNaN(parsedNum)) {
                customSpawnCount = parsedNum;
                enemyName = parts.slice(1).join('x ').trim();
            }
        }

        try {
            const response = await fetch('./data/bestiary/master-bestiary.json');
            if (response.ok) {
                const data = await response.json();
                const allMonsters = data.flatMap(item => item.monster || []);
                const found = allMonsters.find(m => m.name.toLowerCase() === enemyName.toLowerCase());
                if (found) {
                    hp = found.hp?.average || (typeof found.hp === 'number' ? found.hp : 15);
                    ac = Array.isArray(found.ac) ? (found.ac[0].ac || found.ac[0]) : (found.ac || 12);
                }
            }
        } catch (e) { 
            console.error("Could not fetch bestiary stats:", e); 
        }

        const multipliers = { 'F': 3, 'E': 4, 'D': 5, 'C': 6, 'B': 7, 'A': 8, 'S': 1, 'SS': 1 };
        const spawnCount = customSpawnCount !== null ? customSpawnCount : (multipliers[rank] || 4);

        for (let i = 0; i < spawnCount; i++) {
            tState.combatants.push({
                id: Date.now() + Math.random() + i,
                name: `${enemyName} ${i + 1}`,
                hp: hp,
                maxhp: hp,
                ac: ac,
                type: 'enemy',
                init: Math.floor(Math.random() * 20) + 1
            });
            spawnedTotal++;
        }
    }

    tState.combatants.sort((a, b) => b.init - a.init);
    localStorage.setItem(combatStateKey, JSON.stringify(tState));
    alert(`Successfully spawned encounter (${spawnedTotal} total combatants) into your Combat tracker!`);
};

window.openQuestModal = (quest = null) => {
    const modal = document.getElementById('questModal');
    const titleEl = document.getElementById('modalQuestTitle');
    
    document.getElementById('questId').value = quest ? quest.id : '';
    document.getElementById('questTitle').value = quest ? quest.title : '';
    document.getElementById('questRankInput').value = quest ? (quest.rank || 'F') : selectedRank;
    document.getElementById('questTypeInput').value = quest ? (quest.template_type || 'Destroy/Hunt') : 'Destroy/Hunt';
    document.getElementById('questStatus').value = quest ? quest.status : 'Board';
    document.getElementById('questDesc').value = quest ? quest.description : '';
    document.getElementById('questRewards').value = quest ? (quest.reward_gold !== undefined ? formatCurrencyValue(quest.reward_gold) : quest.rewards) : '';
    document.getElementById('questEnemy').value = quest ? (quest.linked_enemy || '') : '';

    const rosterContainer = document.getElementById('modalRosterCheckboxes');
    const assignedIds = quest && quest.assigned_roster ? quest.assigned_roster : [];
    
    rosterContainer.innerHTML = allPartyMembers.map(p => `
        <label style="font-size: 0.85rem; display: flex; align-items: center; gap: 6px; cursor: pointer;">
            <input type="checkbox" name="rosterMember" value="${p.id}" ${assignedIds.includes(String(p.id)) || assignedIds.includes(p.id) ? 'checked' : ''}>
            ${p.character_name} (Lv ${p.level})
        </label>
    `).join('') || '<em style="font-size:0.8rem; color:#666;">No characters found in party.</em>';

    titleEl.innerText = quest ? 'Edit Quest' : 'New Custom Quest';
    modal.style.display = 'flex';
};

window.closeQuestModal = () => {
    document.getElementById('questModal').style.display = 'none';
};

window.saveQuest = async (e) => {
    e.preventDefault();
    const gmId = await getGmUserId();
    if (!gmId) return alert("You must be logged in.");
    activeCampaignId = sessionStorage.getItem('active_campaign_id');

    const id = document.getElementById('questId').value;
    const title = document.getElementById('questTitle').value.trim();
    const rank = document.getElementById('questRankInput').value;
    const template_type = document.getElementById('questTypeInput').value;
    const status = document.getElementById('questStatus').value;
    const description = document.getElementById('questDesc').value.trim();
    const rewardsRaw = document.getElementById('questRewards').value.trim();
    const rewardsCp = parseItemValueToNumber(rewardsRaw);
    const linked_enemy = document.getElementById('questEnemy').value.trim();

    if (status === 'Active') {
        const activeExisting = allQuests.find(q => String(q.status).toLowerCase() === 'active' && String(q.id) !== String(id));
        if (activeExisting) {
            alert(`Cannot set active: "${activeExisting.title}" is already active. Only 1 quest can be active at a time!`);
            return;
        }
    }

    const checkboxes = document.querySelectorAll('input[name="rosterMember"]:checked');
    const assigned_roster = Array.from(checkboxes).map(cb => cb.value);

    const existingQuest = allQuests.find(q => String(q.id) === String(id));
    const ai_flavor = existingQuest ? existingQuest.ai_flavor : description;

    const questData = {
        title,
        rank,
        template_type,
        status,
        description,
        ai_flavor,
        rewards: formatCurrencyValue(rewardsCp),
        linked_enemy,
        assigned_roster,
        reward_gold: rewardsCp,
        reward_item_data: { name: rewardsRaw || "Custom Loot", type: "Gear", value: rewardsCp, weight: 1.0 },
        is_custom: true,
        gm_user_id: gmId,
        campaign_id: activeCampaignId
    };

    let query;
    if (id) {
        query = supabase.from('quests').update(questData).eq('id', id).eq('gm_user_id', gmId);
        if (activeCampaignId) query = query.eq('campaign_id', activeCampaignId);
    } else {
        query = supabase.from('quests').insert([questData]);
    }

    const { error } = await query;
    if (error) {
        console.error("Error saving quest:", error.message);
        return;
    }

    window.closeQuestModal();
    await fetchQuests();
    window.location.reload();
};

window.editQuest = (id) => {
    const quest = allQuests.find(q => String(q.id) === String(id));
    if (quest) window.openQuestModal(quest);
};

window.deleteQuest = async (id) => {
    const gmId = await getGmUserId();
    if (!gmId) return;
    activeCampaignId = sessionStorage.getItem('active_campaign_id');

    let query = supabase.from('quests').delete().eq('id', id).eq('gm_user_id', gmId);
    if (activeCampaignId) query = query.eq('campaign_id', activeCampaignId);

    const { error } = await query;
    if (error) {
        console.error("Error deleting quest:", error.message);
        return;
    }
    await fetchQuests();
};

async function loadGmProfile() {
    const gmId = await getGmUserId();
    if (!gmId) return;

    const { data } = await supabase.from('gm_profiles').select('username').eq('user_id', gmId).maybeSingle();
    const inputEl = document.getElementById('gm-username-input');
    const displayEl = document.getElementById('gm-link-display');

    if (data && data.username && inputEl && displayEl) {
        inputEl.value = data.username;
        const portalUrl = `${window.location.origin}/public?gm=${data.username}`;
        displayEl.innerHTML = `Your Portal Link: <a href="${portalUrl}" target="_blank">${portalUrl}</a>`;
    }
}

window.openPublicViewModal = async () => {
    const gmId = await getGmUserId();
    if (!gmId) return alert("You must be logged in.");

    const modal = document.getElementById('publicModal');
    if (!modal) return;

    const { data: profile } = await supabase.from('gm_profiles').select('username').eq('user_id', gmId).maybeSingle();

    if (profile && profile.username) {
        renderPublicLinkModalView(profile.username);
    } else {
        renderGmIdWarningModalView();
    }

    modal.style.display = 'flex';
};

function renderPublicLinkModalView(username) {
    const modalContent = document.querySelector('#publicModal .modal-content, #publicModal > div') || document.getElementById('publicModal');
    const portalUrl = `${window.location.origin}/public?gm=${username}`;

    modalContent.innerHTML = `
        <h3 style="margin-top: 0; color: #4a2e12;">📜 Player Portal Link</h3>
        <p style="font-size: 0.85rem; color: #554433;">Share this unique link with your players so their portal locks to your campaign board:</p>
        <div style="display: flex; gap: 10px; margin-bottom: 15px;">
            <input type="text" id="publicLinkInput" value="${portalUrl}" readonly style="flex-grow: 1; padding: 6px 10px; border: 1px solid #b59b7e; border-radius: 3px; font-family: monospace; background: #fff;">
            <button onclick="window.copyPublicLink()" class="btn-gold">Copy Link</button>
        </div>
        <div style="text-align: right;">
            <button onclick="window.closePublicModal()" style="background: #6b6b6b; color: white; border: none; padding: 6px 14px; border-radius: 3px; cursor: pointer; font-size: 0.75rem;">Close</button>
        </div>
    `;
}

function renderGmIdWarningModalView() {
    const modalContent = document.querySelector('#publicModal .modal-content, #publicModal > div') || document.getElementById('publicModal');

    modalContent.innerHTML = `
        <h3 style="margin-top: 0; color: #a94442;">⚠️ WARNING!</h3>
        <p style="font-size: 0.9rem; color: #554433; font-weight: bold;">You MUST create a GM ID to proceed before generating a player portal link.</p>
        <div style="margin: 15px 0;">
            <input type="text" id="modal-gm-username-input" placeholder="Enter unique GM ID..." style="width: 100%; box-sizing: border-box; padding: 8px 10px; border: 1px solid #b59b7e; border-radius: 3px; font-family: monospace; margin-bottom: 10px;">
            <button onclick="window.submitModalGmId()" class="btn-gold" style="width: 100%;">Save GM ID</button>
        </div>
        <div style="text-align: right;">
            <button onclick="window.closePublicModal()" style="background: #6b6b6b; color: white; border: none; padding: 6px 14px; border-radius: 3px; cursor: pointer; font-size: 0.75rem;">Cancel</button>
        </div>
    `;
}

window.submitModalGmId = async () => {
    const gmId = await getGmUserId();
    if (!gmId) return alert("You must be logged in.");

    const inputEl = document.getElementById('modal-gm-username-input');
    if (!inputEl) return;

    const username = inputEl.value.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '');
    if (!username) return alert("Please enter a valid GM ID (letters, numbers, hyphens only).");

    const { data: existing } = await supabase.from('gm_profiles').select('user_id').eq('username', username).maybeSingle();
    if (existing && existing.user_id !== gmId) {
        alert("ID already in use");
        return;
    }

    const { error } = await supabase.from('gm_profiles').upsert([
        { user_id: gmId, username: username }
    ], { onConflict: 'user_id' });

    if (error) {
        alert("Error saving GM ID: " + error.message);
        return;
    }

    alert("GM ID saved successfully!");
    renderPublicLinkModalView(username);
};

window.copyPublicLink = () => {
    const input = document.getElementById('publicLinkInput');
    if (!input) return;
    input.select();
    navigator.clipboard.writeText(input.value);
    alert("Public portal link copied to clipboard!");
};

window.closePublicModal = () => {
    const modal = document.getElementById('publicModal');
    if (modal) modal.style.display = 'none';
};

window.previewPlayerQuest = (questId) => {
    const q = allQuests.find(item => String(item.id) === String(questId));
    if (!q) return;

    let modal = document.getElementById('playerQuestPreviewModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'playerQuestPreviewModal';
        modal.style.cssText = 'position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.6); z-index: 9999; display: flex; align-items: center; justify-content: center;';
        document.body.appendChild(modal);
    }

    let rawGold = q.reward_gold !== undefined ? formatCurrencyValue(q.reward_gold) : (q.rewards || "50 gp");
    let rawItem = q.reward_item_data?.name || "";
    let cleanRewardText = rawGold;
    if (rawItem && rawItem.trim() !== '') {
        const linkedItemHtml = `<a href="items.html" onclick="window.setSelectedItem('${rawItem.replace(/'/g, "\\'")}')" style="color: inherit; text-decoration: underline; cursor: pointer;">${rawItem}</a>`;
        cleanRewardText = `${rawGold}, ${linkedItemHtml}`;
    }

    modal.innerHTML = `
        <div style="background: #fffbf0; border: 2px solid #b89855; padding: 20px; border-radius: 6px; width: 90%; max-width: 600px; box-shadow: 0 4px 20px rgba(0,0,0,0.3); max-height: 85vh; overflow-y: auto; position: relative;">
            <div style="position: absolute; top: 10px; right: 15px; font-size: 1.2rem; cursor: pointer; color: #5a0f0f; font-weight: bold;" onclick="window.closePlayerQuestPreview()">✕</div>
            
            <div style="text-align: center; border-bottom: 2px dashed #b89855; padding-bottom: 10px; margin-bottom: 15px;">
                <span style="background: #b89855; color: white; padding: 2px 8px; border-radius: 3px; font-size: 0.75rem; font-weight: bold; text-transform: uppercase;">Rank ${q.rank || 'F'} Contract</span>
                <h3 style="margin: 8px 0 0 0; color: #5a0f0f; text-transform: uppercase; font-family: serif;">${q.title}</h3>
                <span style="font-size: 0.7rem; color: #666; font-style: italic;">(Player Portal Preview)</span>
            </div>

            <div style="margin-bottom: 15px;">
                <h4 style="margin: 0 0 5px 0; font-size: 0.8rem; color: #887855; text-transform: uppercase;">Mission Flavor & Objectives:</h4>
                <div style="font-size: 0.9rem; color: #333; line-height: 1.5; white-space: pre-line; background: rgba(184,152,85,0.07); padding: 10px; border-radius: 4px; border: 1px solid rgba(184,152,85,0.2);">${q.ai_flavor || q.description || 'No description provided.'}</div>
            </div>

            <div style="margin-bottom: 15px;">
                <h4 style="margin: 0 0 5px 0; font-size: 0.8rem; color: #887855; text-transform: uppercase;">Bounty Reward:</h4>
                <div style="font-size: 0.9rem; font-weight: bold; color: #b89855;">🎁 ${cleanRewardText}</div>
            </div>

            <div style="text-align: right; border-top: 1px solid #d3c4a9; padding-top: 12px;">
                <button onclick="window.closePlayerQuestPreview()" style="background: #b89855; color: white; border: none; padding: 6px 16px; border-radius: 3px; cursor: pointer; font-weight: bold; font-size: 0.8rem;">Close Preview</button>
            </div>
        </div>
    `;
    modal.style.display = 'flex';
};

window.closePlayerQuestPreview = () => {
    const modal = document.getElementById('playerQuestPreviewModal');
    if (modal) modal.style.display = 'none';
};

window.addEventListener('click', (e) => {
    const modal = document.getElementById('playerQuestPreviewModal');
    if (modal && e.target === modal) {
        modal.style.display = 'none';
    }
});

function setupGmRealtimeListeners() {
    supabase.channel('gm_quests_sync_global')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'quests' }, () => {
            fetchQuests();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'quest_votes' }, () => {
            fetchQuests();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'gm_settings' }, () => {
            renderVotingToggle();
            fetchQuests();
        })
        .subscribe();
}