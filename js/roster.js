/**
 * Guild Roster Logic (Multi-Guild & Manual Ranking)
 */
import { supabaseClient as supabase } from '../supabaseClient.js';

const DEFAULT_GUILDS = [
    {
        id: 'adventurers',
        name: "Adventurers' Guild",
        ranks: ['F', 'E', 'D', 'C', 'B', 'A', 'S', 'SS'],
        isPrimary: true
    }
];

let guilds = [];
let selectedGuildId = 'adventurers';
let memberGuildRanks = {}; // { [guildId]: { [rosterId]: rankString } }

let roster = [];
let selectedId = null;
let partyMembers = [];
let activeCampaignId = null;

function getGuildsKey() {
    return `gm_guilds_${activeCampaignId || 'default'}`;
}

function getMemberRanksKey() {
    return `gm_roster_guild_ranks_${activeCampaignId || 'default'}`;
}

function loadGuildConfig() {
    try {
        const storedGuilds = JSON.parse(localStorage.getItem(getGuildsKey()) || 'null');
        guilds = Array.isArray(storedGuilds) && storedGuilds.length > 0 ? storedGuilds : [...DEFAULT_GUILDS];
    } catch {
        guilds = [...DEFAULT_GUILDS];
    }

    if (!guilds.some(g => g.id === selectedGuildId)) {
        selectedGuildId = guilds[0].id;
    }

    try {
        const storedRanks = JSON.parse(localStorage.getItem(getMemberRanksKey()) || '{}');
        memberGuildRanks = storedRanks && typeof storedRanks === 'object' ? storedRanks : {};
    } catch {
        memberGuildRanks = {};
    }
}

function saveGuildConfig() {
    localStorage.setItem(getGuildsKey(), JSON.stringify(guilds));
    localStorage.setItem(getMemberRanksKey(), JSON.stringify(memberGuildRanks));
}

function getActiveGuild() {
    return guilds.find(g => g.id === selectedGuildId) || guilds[0];
}

function getMemberRank(adv, guild) {
    if (!guild || !guild.ranks || guild.ranks.length === 0) return 'Unranked';
    const guildMap = memberGuildRanks[guild.id] || {};
    const savedRank = guildMap[adv.id];
    if (savedRank && guild.ranks.includes(savedRank)) return savedRank;
    if (guild.isPrimary && adv.guild_rank && guild.ranks.includes(adv.guild_rank)) return adv.guild_rank;
    return guild.ranks[0];
}

async function setMemberRank(advId, guildId, newRank) {
    const guild = guilds.find(g => g.id === guildId);
    if (!guild || !guild.ranks.includes(newRank)) return;

    if (!memberGuildRanks[guildId]) memberGuildRanks[guildId] = {};
    memberGuildRanks[guildId][advId] = newRank;
    saveGuildConfig();

    const adv = roster.find(r => String(r.id) === String(advId));
    if (guild.isPrimary) {
        const { error } = await supabase
            .from('roster')
            .update({ guild_rank: newRank, updated_at: new Date().toISOString() })
            .eq('id', advId);
        if (error) {
            console.error('Failed to sync primary guild rank:', error);
        } else if (adv) {
            adv.guild_rank = newRank;
        }
    }

    window.render();
}

window.promoteMember = async function(advId, guildId, event) {
    if (event) event.stopPropagation();
    const guild = guilds.find(g => g.id === guildId) || getActiveGuild();
    const adv = roster.find(r => String(r.id) === String(advId));
    if (!guild || !adv) return;

    const currentRank = getMemberRank(adv, guild);
    const idx = guild.ranks.indexOf(currentRank);
    if (idx === -1 || idx >= guild.ranks.length - 1) return;

    await setMemberRank(adv.id, guild.id, guild.ranks[idx + 1]);
};

window.demoteMember = async function(advId, guildId, event) {
    if (event) event.stopPropagation();
    const guild = guilds.find(g => g.id === guildId) || getActiveGuild();
    const adv = roster.find(r => String(r.id) === String(advId));
    if (!guild || !adv) return;

    const currentRank = getMemberRank(adv, guild);
    const idx = guild.ranks.indexOf(currentRank);
    if (idx <= 0) return;

    await setMemberRank(adv.id, guild.id, guild.ranks[idx - 1]);
};

window.selectGuild = function(guildId) {
    selectedGuildId = guildId;
    window.render();
};

window.openGuildModal = function(guildId = null) {
    const modal = document.getElementById('guildModal');
    const titleEl = document.getElementById('guildModalTitle');
    const idEl = document.getElementById('guild-edit-id');
    const nameEl = document.getElementById('guild-name-input');
    const ranksEl = document.getElementById('guild-ranks-input');
    if (!modal) return;

    const existing = guildId ? guilds.find(g => g.id === guildId) : null;
    titleEl.textContent = existing ? 'Edit Guild Ranks' : 'Create Guild';
    idEl.value = existing ? existing.id : '';
    nameEl.value = existing ? existing.name : '';
    ranksEl.value = existing ? existing.ranks.join(', ') : '';

    modal.classList.add('active');
    modal.style.display = 'flex';
};

window.closeGuildModal = function() {
    const modal = document.getElementById('guildModal');
    if (modal) {
        modal.classList.remove('active');
        modal.style.display = 'none';
    }
};

window.saveGuild = function() {
    const id = document.getElementById('guild-edit-id').value.trim();
    const name = document.getElementById('guild-name-input').value.trim();
    const rawRanks = document.getElementById('guild-ranks-input').value;

    if (!name) {
        alert('Please enter a guild name.');
        return;
    }

    const ranks = rawRanks.split(',').map(r => r.trim()).filter(Boolean);
    if (ranks.length < 2) {
        alert('Please enter at least 2 ranks separated by commas.');
        return;
    }

    if (id) {
        const existing = guilds.find(g => g.id === id);
        if (existing) {
            existing.name = name;
            existing.ranks = ranks;
        }
    } else {
        const newId = 'guild_' + Date.now();
        guilds.push({ id: newId, name, ranks, isPrimary: false });
        selectedGuildId = newId;
    }

    saveGuildConfig();
    window.closeGuildModal();
    window.render();
};

window.deleteGuild = function(guildId) {
    const guild = guilds.find(g => g.id === guildId);
    if (!guild) return;
    if (guild.isPrimary || guilds.length <= 1) {
        alert('Cannot delete the primary guild.');
        return;
    }
    if (!confirm(`Delete "${guild.name}" and its custom rank assignments?`)) return;

    guilds = guilds.filter(g => g.id !== guildId);
    delete memberGuildRanks[guildId];
    selectedGuildId = guilds[0].id;
    saveGuildConfig();
    window.render();
};

async function loadRoster() {
    try {
        activeCampaignId = localStorage.getItem('gm_active_campaign_id') || sessionStorage.getItem('active_campaign_id');
        if (!activeCampaignId) {
            roster = [];
            partyMembers = [];
            render();
            return;
        }

        loadGuildConfig();

        const { data: rosterData, error: rosterError } = await supabase
            .from('roster')
            .select('*')
            .eq('campaign_id', activeCampaignId);
        if (rosterError) throw rosterError;

        const { data: partyData, error: partyError } = await supabase
            .from('party')
            .select('id, character_name, class, current_xp, level, campaign_id')
            .eq('campaign_id', activeCampaignId);
        if (partyError) throw partyError;

        partyMembers = partyData || [];

        roster = (rosterData || []).map(rosterItem => {
            const partyMatch = partyMembers.find(p => String(p.id) === String(rosterItem.party_id));
            return {
                ...rosterItem,
                party: partyMatch || null,
                name: partyMatch ? partyMatch.character_name : (rosterItem.name || `Adventurer ${rosterItem.id}`),
                cls: partyMatch ? partyMatch.class : (rosterItem.cls || 'Unknown'),
                level: partyMatch ? partyMatch.level : (rosterItem.level || 1),
                xp: partyMatch ? partyMatch.current_xp : 0
            };
        });

        render();
    } catch (error) {
        console.error("Error loading roster:", error);
    }
}

function calculateLevel(xp) {
    const XP_THRESHOLDS = [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000];
    for (let i = XP_THRESHOLDS.length - 1; i >= 0; i--) {
        if (xp >= XP_THRESHOLDS[i]) return i + 1;
    }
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

window.render = async function() {
    const appRoot = document.getElementById('app-root');
    if (!appRoot) return;

    if (selectedId) {
        appRoot.innerHTML = renderDetailView();
    } else {
        appRoot.innerHTML = renderListView();
        const grid = document.getElementById('roster-grid-container');
        if (grid) {
            grid.addEventListener('click', (e) => {
                if (e.target.closest('button')) return;
                const card = e.target.closest('.roster-card');
                if (card) {
                    selectedId = Number(card.getAttribute('data-id'));
                    window.render();
                }
            });
        }
    }
};

function renderBadge(rank, sizeClass) {
    const c = {
        "F": { bg: "#e6e6e6", border: "#999", text: "#555" },
        "E": { bg: "#e8f0e8", border: "#8fbc8f", text: "#2d3b2d" },
        "D": { bg: "#e6f2f8", border: "#87ceeb", text: "#1a4a5e" },
        "C": { bg: "#f8e6e6", border: "#cd5c5c", text: "#8b0000" },
        "B": { bg: "#f0e6f2", border: "#b39eb5", text: "#4a3b52" },
        "A": { bg: "#fdf8e6", border: "#daa520", text: "#855700" },
        "S": { bg: "#ffebe6", border: "#ff4500", text: "#8b0000" },
        "SS": { bg: "#222", border: "#000", text: "#ffd700" }
    }[rank] || { bg: "#f4ebd0", border: "#b89855", text: "#5a0f0f" };
    return `<div class="rank-badge ${sizeClass}" style="background-color:${c.bg}; border-color:${c.border}; color:${c.text};">${rank}</div>`;
}

function renderGuildTabs() {
    const activeGuild = getActiveGuild();
    return `
        <div class="guild-tabs">
            ${guilds.map(g => `
                <button type="button" class="guild-tab ${g.id === activeGuild.id ? 'active' : ''}" onclick="window.selectGuild('${g.id}')">
                    ${g.name}
                </button>
            `).join('')}
            <button type="button" class="btn btn-sm" onclick="window.openGuildModal()">+ New Guild</button>
            <button type="button" class="btn btn-sm btn-outline" onclick="window.openGuildModal('${activeGuild.id}')">Edit Ranks</button>
            ${!activeGuild.isPrimary ? `<button type="button" class="btn btn-sm btn-demote" onclick="window.deleteGuild('${activeGuild.id}')">Delete Guild</button>` : ''}
        </div>
        <div class="guild-rank-track">
            <strong>${activeGuild.name} Ranks:</strong> ${activeGuild.ranks.join(' → ')}
        </div>
    `;
}

function renderDetailView() {
    const adv = roster.find(r => r.id === selectedId);
    if (!adv) return '<p>Adventurer not found.</p>';

    const level = getSyncedLevel(adv);
    const activeGuild = getActiveGuild();
    const activeRank = getMemberRank(adv, activeGuild);

    const guildRows = guilds.map(g => {
        const rank = getMemberRank(adv, g);
        const idx = g.ranks.indexOf(rank);
        const canDemote = idx > 0;
        const canPromote = idx >= 0 && idx < g.ranks.length - 1;
        return `
            <div style="display:flex; justify-content:space-between; align-items:center; padding:12px; background:#fffbf0; border:1px solid #d3c4a9; border-radius:4px; margin-bottom:10px;">
                <div>
                    <div style="font-weight:bold; color:#5a0f0f;">${g.name}</div>
                    <div style="font-size:0.85rem; color:#666;">Current Rank: <strong>${rank}</strong> (${idx + 1}/${g.ranks.length})</div>
                </div>
                <div style="display:flex; gap:8px;">
                    <button class="btn btn-sm btn-demote" ${!canDemote ? 'disabled' : ''} onclick="window.demoteMember('${adv.id}', '${g.id}', event)">− Demote</button>
                    <button class="btn btn-sm btn-promote" ${!canPromote ? 'disabled' : ''} onclick="window.promoteMember('${adv.id}', '${g.id}', event)">+ Promote</button>
                </div>
            </div>
        `;
    }).join('');

    return `
        <div class="roster-header">
            <button class="btn btn-outline" onclick="window.goBack()">← Back</button>
            <button class="btn btn-demote" onclick="window.removeAdventurer('${adv.id}')">Delete</button>
        </div>

        <div style="text-align: center; padding: 20px;">
            ${renderBadge(activeRank, 'badge-xl')}
            <h2 style="margin: 10px 0 0 0;">${adv.name}</h2>
            <div style="color: #555;">${adv.cls || 'Unknown'} · Level ${level}</div>
        </div>

        <div style="max-width: 600px; margin: 20px auto 0 auto;">
            <h3 style="color:#5a0f0f; border-bottom:1px solid #d3c4a9; padding-bottom:6px;">Guild Ranks (Manual Promotion)</h3>
            ${guildRows}
        </div>
    `;
}

function renderListView() {
    const activeGuild = getActiveGuild();
    let html = `
        <div class="roster-header">
            <h1>Roster</h1>
            <button class="btn" onclick="window.openCreateModal()">+ Register</button>
        </div>
        ${renderGuildTabs()}
        <div class="roster-grid" id="roster-grid-container">
    `;

    if (roster.length === 0) {
        html += `<p>No adventurers registered yet.</p>`;
    } else {
        roster.forEach(adv => {
            const rank = getMemberRank(adv, activeGuild);
            const idx = activeGuild.ranks.indexOf(rank);
            const canDemote = idx > 0;
            const canPromote = idx >= 0 && idx < activeGuild.ranks.length - 1;

            html += `
                <div class="roster-card" data-id="${adv.id}">
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        ${renderBadge(rank, 'badge-md')}
                        <span style="font-size:0.8rem; color:#887855;">Lv. ${getSyncedLevel(adv)}</span>
                    </div>
                    <h3 style="margin:10px 0 4px 0;">${adv.name}</h3>
                    <div style="font-size:0.9rem; color:#555;">${adv.cls || 'Unknown'} • Rank <strong>${rank}</strong></div>
                    <div class="rank-controls">
                        <button type="button" class="btn btn-sm btn-demote" ${!canDemote ? 'disabled' : ''} onclick="window.demoteMember('${adv.id}', '${activeGuild.id}', event)">− Demote</button>
                        <button type="button" class="btn btn-sm btn-promote" ${!canPromote ? 'disabled' : ''} onclick="window.promoteMember('${adv.id}', '${activeGuild.id}', event)">+ Promote</button>
                    </div>
                </div>
            `;
        });
    }
    return html + `</div>`;
}

window.removeAdventurer = async function(id) {
    if (confirm("Delete this adventurer?")) {
        const { error } = await supabase.from('roster').delete().eq('id', id);
        if (error) {
            console.error('Error deleting:', error);
            alert('Failed to delete adventurer.');
            return;
        }
        selectedId = null;
        await loadRoster();
    }
};

window.openCreateModal = function() {
    activeCampaignId = localStorage.getItem('gm_active_campaign_id') || sessionStorage.getItem('active_campaign_id');
    if (!activeCampaignId) {
        alert("Please select or load a campaign from the home page first!");
        return;
    }

    const modal = document.getElementById('createModal');
    if (modal) {
        populatePartyDropdown();
        modal.classList.add('active');
        modal.style.display = 'flex';
        document.getElementById('adv-name').value = '';
        document.getElementById('adv-class').value = '';
        document.getElementById('adv-level').value = '1';
        document.getElementById('adv-party-id').value = '';
        document.getElementById('import-party').value = '';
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

window.saveNewAdventurer = async function() {
    activeCampaignId = localStorage.getItem('gm_active_campaign_id') || sessionStorage.getItem('active_campaign_id');
    if (!activeCampaignId) {
        alert("Please select or load a campaign from the home page first!");
        return;
    }

    const name = document.getElementById('adv-name').value.trim();
    const cls = document.getElementById('adv-class').value;
    const level = parseInt(document.getElementById('adv-level').value) || 1;
    const partyId = document.getElementById('adv-party-id').value;

    if (!name) { alert('Please enter a name for the adventurer.'); return; }
    if (!cls) { alert('Please select a class.'); return; }

    try {
        const primaryGuild = guilds.find(g => g.isPrimary) || guilds[0];
        const newRosterEntry = {
            campaign_id: activeCampaignId,
            name,
            cls,
            level,
            party_id: partyId || null,
            guild_rank: primaryGuild.ranks[0] || 'F',
            gold_earned: 0,
            items_earned: '',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
        };

        const { error } = await supabase.from('roster').insert([newRosterEntry]).select();
        if (error) throw error;

        alert(`Adventurer ${name} registered successfully!`);
        closeCreateModal();
        await loadRoster();
    } catch (error) {
        console.error('Error saving adventurer:', error);
        alert('Failed to save adventurer. Please try again.');
    }
};

document.addEventListener('click', function(event) {
    const createModal = document.getElementById('createModal');
    const guildModal = document.getElementById('guildModal');
    if (event.target === createModal) closeCreateModal();
    if (event.target === guildModal) closeGuildModal();
});

document.addEventListener('DOMContentLoaded', loadRoster);