/**
 * Combat Tracker Logic
 */

import { supabaseClient as supabase } from '../supabaseClient.js';

// EXPOSE FUNCTIONS IMMEDIATELY
window.addCombatant = addCombatant;
window.addEnemy = addEnemy;
window.updateInit = updateInit;
window.updateCondition = updateCondition;
window.removeCondition = removeCondition;
window.setMonsterPreview = setMonsterPreview;
window.rollDice = rollDice;
window.nextTurn = nextTurn;
window.clearAll = clearAll;
window.addSpell = addSpell;
window.removeSpell = removeSpell;
window.sortInit = sortInit;
window.showCondition = showCondition;
window.showAllConditions = showAllConditions;
window.selectMonster = selectMonster;

let combatMonsters = [];
let activeCampaignId = null;
let tState = { round: 1, turn: 0, combatants: [], spells: [] };
let allyData = [];
let partyData = []; // Added for Supabase party sync

function getActiveCampaignId() {
    return localStorage.getItem('gm_active_campaign_id') || sessionStorage.getItem('active_campaign_id');
}

document.addEventListener('DOMContentLoaded', async () => {
    // Retrieve active campaign context from persistent/session storage
    activeCampaignId = getActiveCampaignId();
    if (activeCampaignId) {
        sessionStorage.setItem('active_campaign_id', activeCampaignId);
    }

    // Load campaign-scoped state from localStorage if it exists
    if (activeCampaignId) {
        const scopedStateKey = `combatTrackerState_${activeCampaignId}`;
        const savedState = localStorage.getItem(scopedStateKey);
        if (savedState) {
            try {
                tState = JSON.parse(savedState);
            } catch (e) {
                console.error("Error parsing scoped combat state:", e);
            }
        }
    } else {
        const legacyState = localStorage.getItem('combatTrackerState');
        if (legacyState) {
            try {
                tState = JSON.parse(legacyState);
            } catch (e) {
                console.error("Error parsing legacy combat state:", e);
            }
        }
    }

    await Promise.all([
        loadBestiary(),
        loadAllyData(),
        loadPartyData() // Fetch players from Supabase
    ]);

    // Re-hydrate player name, max HP, AC, and current HP from Supabase partyData
    hydratePartyCombatants();

    initEntityForms();
    drawTracker();
    updateTurnDisplay();

    const enemySearch = document.getElementById('enemy-search');
    if (enemySearch) {
        enemySearch.addEventListener('input', handleMonsterSearch);
    }

    const trackerList = document.getElementById('tracker-list');
    if (trackerList) {
        trackerList.addEventListener('click', handleTrackerClick);
    }
});

async function loadPartyData() {
    try {
        activeCampaignId = getActiveCampaignId();
        let query = supabase.from('party').select('*');

        if (activeCampaignId) {
            query = query.eq('campaign_id', activeCampaignId);
        }

        const { data, error } = await query;
        if (error) throw error;

        partyData = data || [];
        return partyData;
    } catch (error) {
        console.error('Error loading party data:', error);
        partyData = [];
        return [];
    }
}

function hydratePartyCombatants() {
    if (!Array.isArray(tState.combatants) || partyData.length === 0) return;

    let changed = false;
    tState.combatants.forEach(c => {
        if (c.type !== 'player') return;

        const row = partyData.find(p =>
            (c.partyId && String(p.id) === String(c.partyId)) ||
            ((p.character_name || p.name) === c.name)
        );
        if (!row) return;

        c.partyId = row.id;
        const freshName = row.character_name || row.name || c.name;
        const freshMaxHp = row.max_hp ?? c.maxhp;
        const freshAc = row.ac ?? c.ac;
        const freshHp = row.current_hp ?? c.hp;

        if (c.name !== freshName || c.maxhp !== freshMaxHp || c.ac !== freshAc || c.hp !== freshHp) {
            c.name = freshName;
            c.maxhp = freshMaxHp;
            c.ac = freshAc;
            c.hp = Math.max(0, Math.min(freshMaxHp, freshHp));
            changed = true;
        }
    });

    if (changed) save();
}

async function loadAllyData() {
    try {
        activeCampaignId = getActiveCampaignId();
        let query = supabase
            .from('world_entries')
            .select('*')
            .eq('category', 'allies');

        if (activeCampaignId) {
            query = query.eq('campaign_id', activeCampaignId);
        }

        const { data, error } = await query.order('created_at', { ascending: false });

        if (error) throw error;
        allyData = data || [];
        return allyData;
    } catch (error) {
        console.error('Error loading allies:', error);
        allyData = [];
        return [];
    }
}

async function loadBestiary() {
    try {
        const response = await fetch('./data/bestiary/master-bestiary.json');
        if (!response.ok) throw new Error("Failed to load monsters");
        const data = await response.json();
        combatMonsters = data.flatMap(item => item.monster || []);
    } catch (e) {
        console.error("Error loading combat bestiary:", e);
    }
}

function normalize(str) { return (str || '').toLowerCase().trim(); }

function handleMonsterSearch() {
    const q = document.getElementById('enemy-search').value;
    const res = document.getElementById('monster-results');
    if (!res) return;

    if (q.length < 2) { res.style.display = 'none'; return; }

    const filtered = combatMonsters.filter(m => normalize(m.name).includes(normalize(q))).slice(0, 20);
    if (filtered.length === 0) { res.style.display = 'none'; return; }

    res.innerHTML = filtered.map(m => {
        const hp = m.hp?.average || m.hp || 20;
        const ac = Array.isArray(m.ac) ? (m.ac[0].ac || m.ac[0]) : (m.ac || 10);
        return `
            <div class="m-item" onmousedown="selectMonster('${m.name.replace(/'/g, "\\'")}', ${hp}, ${ac})">
                <strong>${m.name}</strong>
                <span style="font-size: 0.8rem; color: #555;">CR ${m.cr || '0'}</span>
            </div>
        `;
    }).join('');
    res.style.display = 'block';
}

function selectMonster(name, hp, ac) {
    const search = document.getElementById('enemy-search');
    const results = document.getElementById('monster-results');
    const addEnemyBtn = document.getElementById('add-enemy-btn');

    if (search) {
        search.value = name;
        search.dataset.hp = hp;
        search.dataset.ac = ac;
    }
    if (results) results.style.display = 'none';
    if (addEnemyBtn) addEnemyBtn.disabled = false;
}

function initEntityForms() {
    const container = document.getElementById('entity-inputs');
    if (!container) return;

    let html = `
        <div style="margin-bottom:10px;">
            <label style="display:inline-block; width:60px;">Player:</label>
            <select id="player-select" style="padding: 3px;">
                ${partyData.length > 0 ? partyData.map(d => `<option value='${JSON.stringify(d).replace(/'/g, "&#39;")}'>${d.character_name || d.name || 'Unknown'}</option>`).join('') : '<option value="">No players found</option>'}
            </select>
            <input type="number" id="player-init" placeholder="Init" style="width:50px; padding: 3px;">
            <button onclick="addCombatant('player')">Add</button>
        </div>
    `;

    html += `
        <div style="margin-bottom:10px;">
            <label style="display:inline-block; width:60px;">Ally:</label>
            <select id="ally-select" style="padding: 3px;">
                ${allyData.length > 0 ? allyData.map(d => `<option value='${JSON.stringify(d).replace(/'/g, "&#39;")}'>${d.name || 'Unknown Ally'}</option>`).join('') : '<option value="">No allies found</option>'}
            </select>
            <input type="number" id="ally-init" placeholder="Init" style="width:50px; padding: 3px;">
            <button onclick="addCombatant('ally')">Add</button>
        </div>
    `;

    container.innerHTML = html;
}

function addCombatant(type) {
    const sel = document.getElementById(type + '-select');
    if (!sel || !sel.value || sel.value === '""') {
        alert(`No valid ${type} selected.`);
        return;
    }

    let d;
    try {
        d = JSON.parse(sel.value);
    } catch (e) {
        alert('Error parsing selection data.');
        return;
    }

    let hp = 20, maxhp = 20, ac = 10, name = 'Unknown';

    if (type === 'player') {
        name = d.character_name || d.name || 'Unknown Player';
        hp = parseInt(d.current_hp) || parseInt(d.max_hp) || 20;
        maxhp = parseInt(d.max_hp) || 20;
        ac = parseInt(d.ac) || 10;
    } else if (type === 'ally') {
        name = d.name || 'Unknown Ally';
        hp = parseInt(d.hp || d.stats?.hp) || 20;
        maxhp = hp;
        ac = parseInt(d.ac || d.stats?.ac) || 10;
    }

    const initInput = document.getElementById(type + '-init');
    const initValue = initInput ? parseInt(initInput.value) : 0;

    const existing = tState.combatants.find(c =>
        type === 'player'
            ? (c.type === 'player' && (String(c.partyId) === String(d.id) || c.name === name))
            : (c.name === name && c.type === type)
    );
    if (existing) {
        alert(`${name} is already in combat!`);
        return;
    }

    tState.combatants.push({
        id: Date.now() + Math.random(),
        partyId: type === 'player' ? d.id : undefined,
        name: name,
        hp: hp,
        maxhp: maxhp,
        ac: ac,
        type: type,
        init: isNaN(initValue) ? Math.floor(Math.random() * 20) + 1 : initValue,
        stats: d.stats || {}
    });

    sortInit();
    save();
    drawTracker();
    updateTurnDisplay();

    if (initInput) initInput.value = '';
}

function addEnemy() {
    const search = document.getElementById('enemy-search');
    const qtyInput = document.getElementById('enemy-qty');
    const initInput = document.getElementById('enemy-init');
    const addEnemyBtn = document.getElementById('add-enemy-btn');

    if (!search) return;

    const qty = parseInt(qtyInput?.value) || 1;
    const initBase = parseInt(initInput?.value);
    const name = search.value;

    if (!name) {
        alert('Please search and select a monster first.');
        return;
    }

    const hp = parseInt(search.dataset.hp || 20);
    const ac = parseInt(search.dataset.ac || 10);

    for (let i = 0; i < qty; i++) {
        tState.combatants.push({
            id: Date.now() + Math.random(),
            name: qty > 1 ? `${name} ${i + 1}` : name,
            hp, maxhp: hp, ac, type: 'enemy',
            init: isNaN(initBase) ? Math.floor(Math.random() * 20) + 1 : initBase
        });
    }

    sortInit();
    save();
    drawTracker();
    updateTurnDisplay();

    search.value = '';
    search.dataset.hp = '';
    search.dataset.ac = '';
    if (addEnemyBtn) addEnemyBtn.disabled = true;
    if (initInput) initInput.value = '';
}

function handleTrackerClick(e) {
    const btn = e.target;
    const id = btn.dataset.id;
    if (!id) return;
    const c = tState.combatants.find(x => x.id == id);
    if (!c) return;

    const amtInput = document.getElementById('amt-' + id);
    const amt = amtInput ? parseInt(amtInput.value) || 1 : 1;

    if (btn.classList.contains('dmg')) c.hp -= amt;
    if (btn.classList.contains('heal')) c.hp += amt;
    if (btn.classList.contains('full')) c.hp = c.maxhp;
    if (btn.classList.contains('dead')) c.hp = 0;
    if (btn.classList.contains('rem')) {
        tState.combatants = tState.combatants.filter(x => x.id != id);
        if (tState.turn >= tState.combatants.length) {
            tState.turn = 0;
        }
        save();
        drawTracker();
        updateTurnDisplay();
        return;
    }

    if (c.hp < 0) c.hp = 0;
    if (c.hp > c.maxhp) c.hp = c.maxhp;

    syncData(c);
    save();
    drawTracker();
    updateTurnDisplay();
}

async function syncData(c) {
    if (!c) return;

    if (c.type === 'player') {
        try {
            const pIndex = partyData.findIndex(x =>
                (c.partyId && String(x.id) === String(c.partyId)) ||
                ((x.character_name || x.name) === c.name)
            );
            if (pIndex > -1) {
                const p = partyData[pIndex];
                c.partyId = p.id;
                const { error } = await supabase
                    .from('party')
                    .update({ current_hp: c.hp })
                    .eq('id', p.id);

                if (error) throw error;
                partyData[pIndex].current_hp = c.hp; // Update local cache
            }
        } catch (error) {
            console.error('Error updating player HP:', error);
        }
    } else if (c.type === 'ally') {
        try {
            const allyIndex = allyData.findIndex(a => a.name === c.name);
            if (allyIndex > -1) {
                const ally = allyData[allyIndex];
                const updatedStats = {
                    ...ally.stats,
                    hp: c.hp,
                    ac: c.ac
                };

                const { error } = await supabase
                    .from('world_entries')
                    .update({
                        hp: c.hp,
                        ac: c.ac,
                        stats: updatedStats
                    })
                    .eq('category', 'allies')
                    .eq('id', ally.id);

                if (error) throw error;
                await loadAllyData();
            }
        } catch (error) {
            console.error('Error updating ally HP:', error);
        }
    }
}

function nextTurn() {
    if (tState.combatants.length === 0) return;

    let startingTurn = tState.turn;
    let advanced = false;

    // Loop through turns until we find a combatant that is NOT a dead enemy
    while (!advanced || (tState.combatants[tState.turn].type === 'enemy' && tState.combatants[tState.turn].hp <= 0)) {
        tState.turn++;
        advanced = true;

        if (tState.turn >= tState.combatants.length) {
            tState.turn = 0;
            tState.round = (tState.round || 1) + 1;

            tState.spells = tState.spells
                .map(s => ({ ...s, rounds: s.rounds - 1 }))
                .filter(s => s.rounds > 0);
        }

        // Failsafe: if somehow ALL combatants are dead enemies, stop looping
        if (tState.turn === startingTurn) break;
    }

    save();
    drawTracker();
    updateTurnDisplay();
}

function drawTracker() {
    const trackerList = document.getElementById('tracker-list');
    const roundSpan = document.getElementById('tracker-round');
    const turnSpan = document.getElementById('tracker-turn-name');

    if (!trackerList) return;

    if (roundSpan) roundSpan.innerText = tState.round || 1;

    if (tState.combatants.length === 0) {
        if (turnSpan) turnSpan.innerText = "None";
        trackerList.innerHTML = '<div style="text-align: center; color: #666; padding: 20px;">No combatants in initiative. Add some above!</div>';
        return;
    }

    const activeCombatant = tState.combatants[tState.turn];
    if (turnSpan) turnSpan.innerText = activeCombatant ? activeCombatant.name : "None";

    trackerList.innerHTML = tState.combatants.map((c, index) => {
        const isCurrentTurn = index === tState.turn;
        return `
        <div class="tracker-card card-${c.type} ${isCurrentTurn ? 'current-turn' : ''}"
             style="${isCurrentTurn ? 'border-left-color: #b89855; border-left-width: 15px; background: rgba(184, 152, 85, 0.1);' : ''}">

            <div style="display:flex; justify-content:space-between;">
                <strong>
                    ${isCurrentTurn ? '▶ ' : ''}
                    ${c.type === 'enemy' ?
                        `<a href="monsters.html" onclick="setMonsterPreview('${c.name.replace(/\s\d+$/, '')}')" style="color: inherit; text-decoration: underline; cursor: pointer;">${c.name}</a>` :
                        c.name
                    }
                    ${isCurrentTurn ? ' ◀' : ''}
                </strong>
                <div>
                    AC: ${c.ac} |
                    INIT: <input type="number" class="init-input" value="${c.init}" onchange="updateInit('${c.id}', this.value)" style="width:50px;">
                    <button class="rem" data-id="${c.id}" style="margin-left:10px; background: #8b0000; color: white; border: none; padding: 2px 8px; cursor: pointer;">X</button>
                </div>
            </div>

            <div style="margin: 5px 0;">
                <select onchange="updateCondition('${c.id}', this.value)" style="background: #222; color: #e0d0c0; border: 1px solid #555; padding: 3px;">
                    <option value="">Add Condition...</option>
                    <option value="Blinded">Blinded</option>
                    <option value="Charmed">Charmed</option>
                    <option value="Deafened">Deafened</option>
                    <option value="Exhaustion">Exhaustion</option>
                    <option value="Frightened">Frightened</option>
                    <option value="Grappled">Grappled</option>
                    <option value="Incapacitated">Incapacitated</option>
                    <option value="Invisible">Invisible</option>
                    <option value="Paralyzed">Paralyzed</option>
                    <option value="Petrified">Petrified</option>
                    <option value="Poisoned">Poisoned</option>
                    <option value="Prone">Prone</option>
                    <option value="Restrained">Restrained</option>
                    <option value="Stunned">Stunned</option>
                    <option value="Unconscious">Unconscious</option>
                </select>
                ${c.condition ? `<span class="condition-tag" style="background:#8b0000; color:white; padding:2px 5px; margin-left:5px; border-radius:3px;">${c.condition} <button onclick="removeCondition('${c.id}')" style="background:transparent; border:none; color:white; cursor:pointer; font-weight:bold;">x</button></span>` : ''}
            </div>

            <div class="hp-bar" style="background: #333; height: 20px; border-radius: 10px; overflow: hidden; margin: 5px 0;">
                <div class="hp-fill" style="width:${Math.max(0, Math.min(100, (c.hp/c.maxhp)*100))}%; height: 100%; background: ${(c.hp/c.maxhp) > 0.5 ? '#4CAF50' : (c.hp/c.maxhp) > 0.25 ? '#FF9800' : '#f44336'}; transition: width 0.3s;"></div>
            </div>

            <div style="display:flex; justify-content:space-between; align-items: center;">
                <span>${c.hp}/${c.maxhp} HP</span>
                <div>
                    <input type="number" id="amt-${c.id}" placeholder="Amt" style="width:50px; background: #333; color: #e0d0c0; border: 1px solid #555; padding: 3px;">
                    <button class="dmg" data-id="${c.id}" style="background: #8b0000; color: white; border: none; padding: 3px 8px; cursor: pointer;">DMG</button>
                    <button class="heal" data-id="${c.id}" style="background: #2e7d32; color: white; border: none; padding: 3px 8px; cursor: pointer;">HEAL</button>
                    <button class="full" data-id="${c.id}" style="background: #1976d2; color: white; border: none; padding: 3px 8px; cursor: pointer;">FULL</button>
                    <button class="dead" data-id="${c.id}" style="background: #333; color: white; border: none; padding: 3px 8px; cursor: pointer;">DEAD</button>
                </div>
            </div>
        </div>`;
    }).join('');

    const spellList = document.getElementById('spell-list');
    if (spellList) {
        spellList.innerHTML = tState.spells.length > 0
            ? tState.spells.map((s, idx) => `
                <div style="border:1px solid #555; padding:5px; background: #222; color: #e0d0c0; margin-bottom: 5px; display: flex; justify-content: space-between; align-items: center;">
                    <span>${s.label} (<span style="color: #7cfc00; font-weight: bold;">${s.rounds}</span>)</span>
                    <button onclick="removeSpell(${idx})" style="background: #8b0000; color: white; border: none; padding: 2px 8px; cursor: pointer;">X</button>
                </div>`).join('')
            : '<div style="color: #666; font-style: italic;">No active spells</div>';
    }
}

function updateTurnDisplay() {
    const roundSpan = document.getElementById('tracker-round');
    const turnNameSpan = document.getElementById('tracker-turn-name') || document.getElementById('current-turn-name');
    const turnCounterSpan = document.getElementById('turn-counter');

    if (roundSpan) roundSpan.innerText = tState.round || 1;

    if (tState.combatants.length > 0) {
        const current = tState.combatants[tState.turn];
        if (current) {
            if (turnNameSpan) turnNameSpan.innerText = current.name;
            if (turnCounterSpan) turnCounterSpan.innerText = `(${tState.turn + 1}/${tState.combatants.length})`;
        }
    } else {
        if (turnNameSpan) turnNameSpan.innerText = 'None';
        if (turnCounterSpan) turnCounterSpan.innerText = '';
    }
}

function updateInit(id, val) {
    const c = tState.combatants.find(x => x.id == id);
    if (c) {
        c.init = parseInt(val) || 0;
        sortInit();
        save();
        drawTracker();
        updateTurnDisplay();
    }
}

function updateCondition(id, cond) {
    const c = tState.combatants.find(x => x.id == id);
    if (c && cond) {
        c.condition = cond;
        save();
        drawTracker();
        updateTurnDisplay();
    }
}

function removeCondition(id) {
    const c = tState.combatants.find(x => x.id == id);
    if (c) {
        delete c.condition;
        save();
        drawTracker();
        updateTurnDisplay();
    }
}

function setMonsterPreview(name) {
    localStorage.setItem('lastSelectedMonster', name);
}

document.addEventListener('mousedown', (e) => {
    const res = document.getElementById('monster-results');
    if (res && !res.contains(e.target) && e.target !== document.getElementById('enemy-search')) {
        res.style.display = 'none';
    }
});

function rollDice(s) {
    const diceRes = document.getElementById('dice-result');
    if (diceRes) {
        diceRes.innerText = Math.floor(Math.random() * s) + 1;
    }
}

function save() {
    activeCampaignId = getActiveCampaignId();
    if (activeCampaignId) {
        localStorage.setItem(`combatTrackerState_${activeCampaignId}`, JSON.stringify(tState));
    } else {
        localStorage.setItem('combatTrackerState', JSON.stringify(tState));
    }
}

function clearAll() {
    if (confirm("Are you sure you want to clear the entire combat tracker?")) {
        tState = { round: 1, turn: 0, combatants: [], spells: [] };
        save();
        drawTracker();
        updateTurnDisplay();
    }
}

function addSpell() {
    const spellInput = document.getElementById('spell-input');
    const spellTimer = document.getElementById('spell-timer');
    if (!spellInput) return;

    const lbl = spellInput.value;
    const rnd = spellTimer?.value;
    if (lbl && lbl.trim()) {
        tState.spells.push({ label: lbl.trim(), rounds: parseInt(rnd) || 0 });
        spellInput.value = '';
        if (spellTimer) spellTimer.value = '';
        save();
        drawTracker();
    }
}

function removeSpell(idx) {
    tState.spells.splice(idx, 1);
    save();
    drawTracker();
}

function sortInit() {
    if (tState.combatants.length === 0) return;

    tState.combatants.sort((a, b) => {
        if (b.init === a.init) {
            return a.name.localeCompare(b.name);
        }
        return b.init - a.init;
    });

    tState.turn = 0;
    save();
    drawTracker();
    updateTurnDisplay();
}

function parseMarkup(text) {
    if (!text) return '';
    text = text.replace(/{@atk mw}/gi, 'Melee Weapon Attack:');
    text = text.replace(/{@atk rw}/gi, 'Ranged Weapon Attack:');
    text = text.replace(/{@h}/gi, '<strong>Hit:</strong> ');
    text = text.replace(/{@hit (\d+)}/gi, '+$1');
    text = text.replace(/{@recharge\s?(\d+)?}/gi, (match, p1) => p1 ? ` (Recharge ${p1}–6)` : ' (Recharge)');
    text = text.replace(/{@dc ([^}]+)}/gi, '<strong>DC $1</strong>');

    text = text.replace(/{@condition ([^}]+)}/gi, (match, inner) => {
        const parts = inner.split('|');
        const name = parts[0];
        let display = parts[0];
        if (parts.length > 2 && parts[2]) display = parts[2];
        return `<span class="condition-link" onclick="showCondition('${name.replace(/'/g, "\\'")}')" style="color: #8b0000; text-decoration: underline; cursor: pointer;"><strong>${display}</strong></span>`;
    });

    text = text.replace(/{@spell ([^}]+)}/gi, (match, inner) => {
        const parts = inner.split('|');
        let display = parts[0];
        if (parts.length > 2 && parts[2]) display = parts[2];
        return `<em>${display}</em>`;
    });

    text = text.replace(/{@(?:variantrule|action|status|creature|item|book|adventure|skill|damage|dice|sense|background|class) ([^}]+)}/gi, (match, inner) => {
        const parts = inner.split('|');
        let display = parts[0];
        if (parts.length > 3 && parts[3]) {
            display = parts[3];
        } else if (parts.length > 2 && parts[2]) {
            display = parts[2];
        }
        return display;
    });

    text = text.replace(/{@note (.*?)}/gi, '<em>Note: $1</em>');
    text = text.replace(/\|XPHB/g, '');
    text = text.replace(/{@.*?}/g, "");
    return text;
}

function renderEntries(entries) {
    if (!entries) return '';
    if (!Array.isArray(entries)) entries = [entries];

    return entries.map(e => {
        if (typeof e === 'string') return `<p>${parseMarkup(e)}</p>`;

        let html = '';

        if (e.type === 'list') {
            html += `<ul style="margin-top: 5px; margin-bottom: 10px; padding-left: 20px;">`;
            (e.items || []).forEach(item => {
                if (typeof item === 'string') {
                    html += `<li>${parseMarkup(item)}</li>`;
                } else if (item.type === 'item') {
                    html += `<li style="margin-bottom: 5px;"><strong>${parseMarkup(item.name)}:</strong> ${parseMarkup(item.entry || '')}</li>`;
                } else {
                    html += `<li>${renderEntries([item])}</li>`;
                }
            });
            html += `</ul>`;
        } else if (e.type === 'table') {
            html += `<table style="width:100%; border-collapse: collapse; margin-bottom: 10px;">`;
            if (e.colLabels) {
                html += `<tr>${e.colLabels.map(label => `<th style="border: 1px solid #c5a16a; padding: 5px; text-align: left;">${parseMarkup(label)}</th>`).join('')}</tr>`;
            }
            if (e.rows) {
                e.rows.forEach(row => {
                    html += `<tr>${row.map(cell => `<td style="border: 1px solid #c5a16a; padding: 5px;">${parseMarkup(cell)}</td>`).join('')}</tr>`;
                });
            }
            html += `</table>`;
        } else {
            if (e.name) html += `<h4>${parseMarkup(e.name)}</h4>`;
            if (e.entries) html += renderEntries(e.entries);
        }
        return html;
    }).join('');
}

async function showCondition(conditionName) {
    try {
        const response = await fetch('./data/conditionsdiseases.json');
        const data = await response.json();

        const allEntries = [
            ...(data.condition || []),
            ...(data.disease || []),
            ...(data.status || [])
        ];

        const matches = allEntries.filter(c => c.name.toLowerCase() === conditionName.toLowerCase());
        const condition = matches.find(m => m.source === 'XPHB') || matches[0];

        const modal = document.getElementById('conditionModal');

        if (condition) {
            document.getElementById('modalTitle').innerText = condition.name;
            document.getElementById('modalBody').innerHTML = renderEntries(condition.entries);
        } else {
            document.getElementById('modalTitle').innerText = conditionName;
            document.getElementById('modalBody').innerHTML = "Description not found.";
        }

        if (modal) modal.style.display = 'flex';
    } catch (e) {
        console.error("Failed to load condition file:", e);
        alert("Could not load condition details.");
    }
}

async function showAllConditions() {
    try {
        const response = await fetch('./data/conditionsdiseases.json');
        const data = await response.json();

        const conditions = data.condition || [];
        const uniqueConditions = [];
        const seenNames = new Set();

        conditions.forEach(c => {
            if (!seenNames.has(c.name)) {
                seenNames.add(c.name);
                uniqueConditions.push(c);
            }
        });

        const modal = document.getElementById('conditionModal');
        const modalTitle = document.getElementById('modalTitle');
        const modalBody = document.getElementById('modalBody');

        if (modalTitle) modalTitle.innerText = "Conditions";
        if (modalBody) {
            modalBody.innerHTML = uniqueConditions.map(c => `
                <div onclick="showCondition('${c.name.replace(/'/g, "\\'")}')"
                     style="cursor:pointer; padding:8px; border-bottom:1px solid #555;">${c.name}</div>
            `).join('');
        }

        if (modal) modal.style.display = 'flex';
    } catch (e) {
        console.error("Error loading conditions:", e);
    }
}