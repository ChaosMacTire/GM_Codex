/**
 * Party Management Logic (Cleaned: Stats, Currency, Ranks & Rest)
 */
import { supabaseClient } from '../supabaseClient.js';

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

let party = [];
let targetGmId = null;
let activeCampaignId = null;

function getActiveCampaignId() {
    return localStorage.getItem('gm_active_campaign_id') || sessionStorage.getItem('active_campaign_id');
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

async function fetchParty() {
    try {
        activeCampaignId = getActiveCampaignId();
        if (!activeCampaignId || !targetGmId) {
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

        party = (data || []).map(row => ({
            id: row.id,
            characterName: row.character_name || '',
            playerName: row.player_name || '',
            cls: row.class || '',
            race: row.race || '',
            level: row.level || 1,
            xp: row.current_xp || 0,
            maxHp: row.max_hp ?? '',
            currentHp: row.current_hp ?? '',
            ac: row.ac ?? '',
            guildRank: row.guild_rank || 'F',
            passivePerception: row.passive_perception ?? '',
            spellSaveDC: row.spell_save_dc ?? '',
            classResources: row.class_resources || '',
            diseases: row.diseases || '',
            currency: row.currency && typeof row.currency === 'object'
                ? { pp: row.currency.pp || 0, gp: row.currency.gp || 0, sp: row.currency.sp || 0, cp: row.currency.cp || 0 }
                : { pp: 0, gp: 0, sp: 0, cp: 0 },
            created_at: row.created_at || new Date().toISOString(),
            isSaved: true
        }));

        renderParty();
    } catch (error) {
        console.error('Error fetching party:', error);
        party = [];
        renderParty();
    }
}

async function saveParty() {
    const { data: { session } } = await supabaseClient.auth.getSession();
    activeCampaignId = getActiveCampaignId();
    if (!session || !activeCampaignId || party.length === 0) return;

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
            current_xp: parseInt(char.xp) || 0,
            max_hp: char.maxHp === '' ? null : parseInt(char.maxHp),
            current_hp: char.currentHp === '' ? null : parseInt(char.currentHp),
            ac: char.ac === '' ? null : parseInt(char.ac),
            guild_rank: char.guildRank || 'F',
            passive_perception: char.passivePerception === '' ? null : parseInt(char.passivePerception),
            spell_save_dc: char.spellSaveDC === '' ? null : parseInt(char.spellSaveDC),
            class_resources: char.classResources || null,
            diseases: char.diseases || null,
            currency: char.currency || { pp: 0, gp: 0, sp: 0, cp: 0 },
            created_at: char.created_at || new Date().toISOString(),
            updated_at: new Date().toISOString()
        }));

        const { error } = await supabaseClient.from('party').upsert(dbCharacters);
        if (error) throw error;
    } catch (error) {
        console.error('Error saving party:', error);
    }
}

async function addNewCharacter() {
    activeCampaignId = getActiveCampaignId();
    if (!targetGmId || !activeCampaignId) {
        alert('Please sign in and select a campaign on the Home page first.');
        return;
    }

    const newCharPayload = {
        gm_user_id: targetGmId,
        campaign_id: activeCampaignId,
        character_name: 'New Character',
        player_name: '',
        class: null,
        race: null,
        level: 1,
        current_xp: 0,
        max_hp: 10,
        current_hp: 10,
        ac: 10,
        guild_rank: 'F',
        currency: { pp: 0, gp: 0, sp: 0, cp: 0 }
    };

    const { data, error } = await supabaseClient
        .from('party')
        .insert([newCharPayload])
        .select()
        .single();

    if (error) {
        alert('Error adding character: ' + error.message);
        return;
    }

    party.push({
        id: data.id,
        characterName: data.character_name || '',
        playerName: data.player_name || '',
        cls: data.class || '',
        race: data.race || '',
        level: data.level || 1,
        xp: data.current_xp || 0,
        maxHp: data.max_hp ?? 10,
        currentHp: data.current_hp ?? 10,
        ac: data.ac ?? 10,
        guildRank: data.guild_rank || 'F',
        passivePerception: data.passive_perception ?? '',
        spellSaveDC: data.spell_save_dc ?? '',
        classResources: data.class_resources || '',
        diseases: data.diseases || '',
        currency: data.currency || { pp: 0, gp: 0, sp: 0, cp: 0 },
        created_at: data.created_at || new Date().toISOString(),
        isSaved: false
    });

    renderParty();
}

async function performLongRest() {
    if (party.length === 0) return;
    if (!confirm('Restore all party members to Max HP?')) return;

    party.forEach(c => {
        if (c.maxHp !== '' && c.maxHp !== null && c.maxHp !== undefined) {
            c.currentHp = c.maxHp;
        }
    });

    await saveParty();
    renderParty();
    alert('Long rest complete! Party HP restored.');
}

async function deleteCharacter(id) {
    try {
        await supabaseClient.from('roster').delete().eq('party_id', id);
        await supabaseClient.from('party').delete().eq('id', id);
        party = party.filter(c => c.id !== id);
        renderParty();
    } catch (error) {
        console.error('Error deleting character:', error);
    }
}

window.updateCharacterRank = async (characterId, newRank) => {
    try {
        const char = party.find(c => String(c.id) === String(characterId));
        if (char) char.guildRank = newRank;

        const { error } = await supabaseClient
            .from('party')
            .update({ guild_rank: newRank, updated_at: new Date().toISOString() })
            .eq('id', characterId);

        if (error) throw error;
        renderParty();
    } catch (err) {
        console.error("Error updating character guild rank:", err);
        alert("Failed to update guild rank.");
    }
};

window.updateCharCurrency = async (entityId, coinType, val) => {
    const char = party.find(c => String(c.id) === String(entityId));
    if (!char) return;
    if (typeof char.currency !== 'object' || char.currency === null) {
        char.currency = { pp: 0, gp: 0, sp: 0, cp: 0 };
    }
    char.currency[coinType] = Math.max(0, parseInt(val) || 0);

    const { error } = await supabaseClient
        .from('party')
        .update({ currency: char.currency, updated_at: new Date().toISOString() })
        .eq('id', char.id);

    if (error) console.error('Error updating currency:', error);
};

const createField = (char, index, label, key, span, type = 'text', alwaysEditable = false) => {
    const isLocked = char.isSaved && !alwaysEditable;
    const value = char[key] ?? '';
    const content = isLocked
        ? `<div style="background: rgba(0,0,0,0.05); padding: 4px 8px; min-height: 28px; border: 1px solid transparent; width: 100%; box-sizing: border-box; font-size: 0.85rem; color: #111;">${value !== '' ? value : '<span style="color:#a89f91; font-style:italic;">—</span>'}</div>`
        : `<input type="${type}" value="${value}" onchange="window.updateChar(${index}, '${key}', this.value)" style="width: 100%; box-sizing: border-box; background: rgba(255,255,255,0.7); border: 1px solid #d3c4a9; padding: 4px 6px; font-size: 0.85rem;">`;

    return `
        <div class="${span}" style="display:flex; flex-direction:column;">
            <label style="font-size: 0.65rem; color: #887855; text-transform: uppercase; margin-bottom: 2px;">${label}</label>
            ${content}
        </div>
    `;
};

const createDropdown = (char, index, label, key, span, options) => {
    const isLocked = char.isSaved;
    const value = char[key] || '';
    const content = isLocked
        ? `<div style="background: rgba(0,0,0,0.05); padding: 4px 8px; min-height: 28px; border: 1px solid transparent; width: 100%; box-sizing: border-box; font-size: 0.85rem; color: #111;">${value || '<span style="color:#a89f91; font-style:italic;">—</span>'}</div>`
        : `<select onchange="window.updateChar(${index}, '${key}', this.value)" style="width: 100%; box-sizing: border-box; background: rgba(255,255,255,0.7); border: 1px solid #d3c4a9; padding: 4px 6px; font-size: 0.85rem;">
            <option value="">— Select —</option>
            ${options.map(opt => `<option value="${opt}" ${value === opt ? 'selected' : ''}>${opt}</option>`).join('')}
           </select>`;

    return `
        <div class="${span}" style="display:flex; flex-direction:column;">
            <label style="font-size: 0.65rem; color: #887855; text-transform: uppercase; margin-bottom: 2px;">${label}</label>
            ${content}
        </div>
    `;
};

const createXpBar = (char, index) => {
    const xp = parseInt(char.xp || 0);
    const level = calculateLevel(xp);
    const progress = getXpProgress(xp);
    const nextXp = level < 20 ? XP_THRESHOLDS[level] : 'Max';

    return `
        <div class="col-2" style="display:flex; flex-direction:column;">
            <label style="font-size: 0.65rem; color: #887855; text-transform: uppercase;">Level ${level}</label>
            <div class="xp-container" onclick="window.promptXp(${index}, ${xp})" title="Click to edit XP">
                <div class="xp-bar" style="width: ${progress}%"></div>
            </div>
            <div class="xp-text">${xp} / ${nextXp} XP</div>
        </div>
    `;
};

const createCurrencyUI = (char) => {
    const curr = char.currency || { pp: 0, gp: 0, sp: 0, cp: 0 };
    return `
        <div class="col-6">
            <label style="font-size: 0.65rem; color: #887855; text-transform: uppercase;">Currency</label>
            <div class="currency-strip">
                <div class="currency-field">
                    <label>PP</label>
                    <input type="number" min="0" value="${curr.pp || 0}" onchange="window.updateCharCurrency('${char.id}', 'pp', this.value)">
                </div>
                <div class="currency-field">
                    <label>GP</label>
                    <input type="number" min="0" value="${curr.gp || 0}" onchange="window.updateCharCurrency('${char.id}', 'gp', this.value)">
                </div>
                <div class="currency-field">
                    <label>SP</label>
                    <input type="number" min="0" value="${curr.sp || 0}" onchange="window.updateCharCurrency('${char.id}', 'sp', this.value)">
                </div>
                <div class="currency-field">
                    <label>CP</label>
                    <input type="number" min="0" value="${curr.cp || 0}" onchange="window.updateCharCurrency('${char.id}', 'cp', this.value)">
                </div>
            </div>
        </div>
    `;
};

function renderParty() {
    const list = document.getElementById('party-list');
    if (!list) return;

    if (party.length === 0) {
        list.innerHTML = `<div style="grid-column: 1 / -1; text-align: center; padding: 30px; color: #666; font-style: italic; background: #fffbf0; border: 1px dashed #d3c4a9; border-radius: 4px;">No characters in this campaign yet. Click <strong>+ ADD CHARACTER</strong> to create one.</div>`;
        return;
    }

    const availableRanks = ['F', 'E', 'D', 'C', 'B', 'A', 'S', 'SS'];

    list.innerHTML = party.map((char, i) => {
        const isCaster = ['Artificer', 'Bard', 'Cleric', 'Druid', 'Paladin', 'Ranger', 'Sorcerer', 'Warlock', 'Wizard'].includes(char.cls);
        const toggleButton = char.isSaved
            ? `<button onclick="window.toggleSave(${i})" style="font-size: 0.65rem; padding: 4px 10px; cursor: pointer; text-transform: uppercase; background: rgba(0,0,0,0.05); border: 1px solid #d3c4a9; color: #555;">Edit</button>`
            : `<button onclick="window.toggleSave(${i})" style="font-size: 0.65rem; padding: 4px 10px; cursor: pointer; text-transform: uppercase; background: linear-gradient(to bottom right, #e0d0a7, #b89855); border: 1px solid #b89855; color: #111;">Save</button>`;

        return `
        <div class="party-card">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px; gap: 8px; flex-wrap: wrap;">
                <h4 style="margin: 0; color: #5a0f0f; text-transform: uppercase; letter-spacing: 0.08em;">${char.characterName || 'New Character'}</h4>
                <div style="display: flex; gap: 6px; align-items: center;">
                    <div style="display: flex; align-items: center; gap: 4px; background: rgba(184,152,85,0.1); padding: 2px 6px; border: 1px solid #b89855; border-radius: 3px;">
                        <span style="font-size: 0.65rem; font-weight: bold; color: #5a0f0f;">Rank:</span>
                        <select onchange="window.updateCharacterRank('${char.id}', this.value)" style="font-size: 0.75rem; background: #fffbf0; border: none; cursor: pointer; font-weight: bold; color: #5a0f0f;">
                            ${availableRanks.map(r => `<option value="${r}" ${(char.guildRank \vert{}\vert{} 'F') === r ? 'selected' : ''}>${r}</option>`).join('')}
                        </select>
                    </div>
                    ${toggleButton}
                    <button onclick="window.removeChar(${i})" style="font-size: 0.65rem; padding: 4px 10px; cursor: pointer; text-transform: uppercase; background: #5a0f0f; color: #fffbf0; border: 1px solid #c92a2a;">Remove</button>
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

                ${createCurrencyUI(char)}

                <div class="col-6" style="margin-top: 6px;">
                    <label style="font-size: 0.65rem; color: #887855; text-transform: uppercase;">Diseases / Curses / Notes</label>
                    <textarea onchange="window.updateChar(${i}, 'diseases', this.value)" style="width:100%; box-sizing:border-box; border:1px solid #d3c4a9; padding:5px; font-family:'Georgia', serif;" rows="2">${char.diseases || ''}</textarea>
                </div>
            </div>
        </div>
        `;
    }).join('');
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
        await deleteCharacter(party[index].id);
    }
};

document.addEventListener('DOMContentLoaded', async () => {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (session?.user) {
        targetGmId = session.user.id;
    }

    const addBtn = document.getElementById('btn-add-char');
    if (addBtn) addBtn.addEventListener('click', addNewCharacter);

    const restBtn = document.getElementById('btn-long-rest');
    if (restBtn) restBtn.addEventListener('click', performLongRest);

    await fetchParty();
});