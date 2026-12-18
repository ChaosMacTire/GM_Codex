/**
 * Monsters Compendium Logic
 */

let allMonsters = [];
let selectedType = 'all';

// --- 1. Helper Functions ---

function parseMarkup(text) {
    if (!text) return '';

    // 1. Static simple tags
    text = text.replace(/{@atk mw}/gi, 'Melee Weapon Attack:');
    text = text.replace(/{@atk rw}/gi, 'Ranged Weapon Attack:');
    text = text.replace(/{@h}/gi, '<strong>Hit:</strong> ');
    text = text.replace(/{@hit (\d+)}/gi, '+$1');
    text = text.replace(/{@recharge\s?(\d+)?}/gi, (match, p1) => p1 ? ` (Recharge ${p1}–6)` : ' (Recharge)');
    text = text.replace(/{@dc ([^}]+)}/gi, '<strong>DC $1</strong>');

    // 2. Leaf tags with special formatting (processed inner-first to avoid nested tag destruction)
    text = text.replace(/{@condition ([^}]+)}/gi, (match, inner) => {
        const parts = inner.split('|');
        const name = parts[0];
        let display = parts[0];
        if (parts.length > 2 && parts[2]) display = parts[2];
        return `<span class="condition-link" onclick="window.showCondition('${name.replace(/'/g, "\\'")}')" style="color: #8b0000; text-decoration: underline; cursor: pointer;"><strong>${display}</strong></span>`;
    });

    text = text.replace(/{@spell ([^}]+)}/gi, (match, inner) => {
        const parts = inner.split('|');
        let display = parts[0];
        if (parts.length > 2 && parts[2]) display = parts[2];
        return `<em>${display}</em>`;
    });
    
    // 3. Generic Tags (Extracts the correct display text from variantrule, action, item, etc.)
    text = text.replace(/{@(?:variantrule|action|status|creature|item|book|adventure|skill|damage|dice|sense|background|class) ([^}]+)}/gi, (match, inner) => {
        const parts = inner.split('|');
        let display = parts[0];
        if (parts.length > 3 && parts[3]) {
            display = parts[3]; // Used for complex tags like books/adventures
        } else if (parts.length > 2 && parts[2]) {
            display = parts[2]; // Used for standard 3-part tags
        }
        return display;
    });

    // 4. Wrapper tags (processed last to catch any parsed leaf tags inside them)
    text = text.replace(/{@note (.*?)}/gi, '<em>Note: $1</em>');

    // 5. Cleanup
    text = text.replace(/\|XPHB/g, '');
    text = text.replace(/{@.*?}/g, ""); // Catch-all for any unhandled tags to prevent raw braces

    return text;
}

function getFullSize(size) {
    if (!size || !Array.isArray(size)) return 'Medium';
    const sizeMap = { 'T': 'Tiny', 'S': 'Small', 'M': 'Medium', 'L': 'Large', 'H': 'Huge', 'G': 'Gargantuan' };
    return sizeMap[size[0]] || size[0];
}

function getBaseType(typeData) {
    if (!typeData) return 'unknown';
    if (typeof typeData === 'object') return typeData.type || 'unknown';
    return typeData;
}

function getFullAlignment(alignArr) {
    if (!alignArr || !Array.isArray(alignArr)) return 'Unaligned';
    const map = { 'L': 'Lawful', 'C': 'Chaotic', 'N': 'Neutral', 'E': 'Evil', 'G': 'Good', 'U': 'Unaligned', 'A': 'Any alignment' };
    if (alignArr.length === 1) {
        if (alignArr[0] === 'N') return 'Neutral';
        if (alignArr[0] === 'U') return 'Unaligned';
        if (alignArr[0] === 'A') return 'Any alignment';
    }
    if (alignArr.length === 2) return `${map[alignArr[0]] || ''} ${map[alignArr[1]] || ''}`.trim();
    return alignArr.map(a => map[a] || a).join(' ');
}

function getCR(crData) {
    if (!crData) return '—';
    return typeof crData === 'object' ? String(crData.cr) : String(crData);
}

function getAC(acData) {
    if (!acData || !Array.isArray(acData)) return '—';
    return acData[0].ac || acData[0];
}

// Single Global Helper to recursively parse and render layout structures (lists, tables, nested entries)
function renderEntries(entries) {
    if (!entries) return '';
    if (!Array.isArray(entries)) entries = [entries]; // Ensure iterable
    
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

// --- 2. Core Logic ---

async function init() {
    const list = document.getElementById('monsterList');
    try {
        const response = await fetch('./data/bestiary/master-bestiary.json');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        
        const data = await response.json();
        allMonsters = data.flatMap(item => item.monster || []);
        
        if (allMonsters.length === 0) {
            list.innerHTML = "Compendium loaded, but no monsters found.";
            return;
        }
        
        const searchInput = document.getElementById('monsterSearch');
        const crFilter = document.getElementById('crFilter');
        
        if (crFilter) crFilter.value = localStorage.getItem('monsterCRTerm') || 'all';
        selectedType = localStorage.getItem('monsterTypeTerm') || 'all';

        const clickedMonster = localStorage.getItem('lastSelectedMonster');
        
        if (clickedMonster) {
            // Strip any trailing combat numbers (e.g., "Goblin 1" -> "Goblin")
            const cleanMonsterName = clickedMonster.replace(/\s\d+$/, '').trim();
            
            if (searchInput) searchInput.value = cleanMonsterName;
            localStorage.setItem('monsterSearchTerm', cleanMonsterName);
            
            window.filterMonsters();
            
            // Force select and render the stat block after the DOM updates
            setTimeout(() => {
                const targetMonster = allMonsters.find(m => m.name.toLowerCase() === cleanMonsterName.toLowerCase());
                if (targetMonster) {
                    window.showMonster(targetMonster.name);
                }
            }, 100);
            
            localStorage.removeItem('lastSelectedMonster');
        } else {
            if (searchInput) searchInput.value = localStorage.getItem('monsterSearchTerm') || '';
            window.filterMonsters();
        }
        
    } catch (e) {
        if (list) list.innerHTML = "Error loading compendium. Check Console.";
        console.error("Monsters Load Error:", e);
    }
}

window.filterMonsters = () => {
    if (allMonsters.length === 0) return;

    const term = document.getElementById('monsterSearch')?.value.toLowerCase() || '';
    const cr = document.getElementById('crFilter')?.value || 'all';
    
    localStorage.setItem('monsterSearchTerm', term);
    localStorage.setItem('monsterCRTerm', cr);
    localStorage.setItem('monsterTypeTerm', selectedType);
    
    const filtered = allMonsters.filter(m => {
        const matchesName = m.name?.toLowerCase().includes(term);
        const rawType = String(getBaseType(m.type)).toLowerCase();
        const matchesType = selectedType === 'all' || rawType === selectedType.toLowerCase();
        const matchesCR = cr === 'all' || getCR(m.cr) === cr;
        return matchesName && matchesType && matchesCR;
    });
    
    filtered.sort((a, b) => a.name.localeCompare(b.name));
    renderSidebar(filtered);
};

function renderSidebar(monsters) {
    const list = document.getElementById('monsterList');
    if (!list) return;
    
    if (monsters.length === 0) {
        list.innerHTML = "No monsters found.";
        return;
    }

    const displayList = monsters.slice(0, 100);
    const suffix = monsters.length > 100 ? `<div style="padding:10px; font-size:12px; color:#666;">...and ${monsters.length - 100} more</div>` : '';

    list.innerHTML = displayList.map(m => `
        <div class="monster-item" onclick="showMonster('${m.name.replace(/'/g, "\\'")}')" style="cursor:pointer; padding:5px; border-bottom:1px solid #ccc;">
            <span>${m.name}</span>
            <span class="cr" style="float:right;">CR ${getCR(m.cr)}</span>
        </div>
    `).join('') + suffix;
}

window.setType = (type) => {
    selectedType = type.toLowerCase();
    localStorage.setItem('monsterTypeTerm', selectedType);
    window.filterMonsters();
};

window.showCondition = async (conditionName) => {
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
            console.log("Could not find condition named:", conditionName);
        }
        
        modal.style.display = 'flex';
    } catch (e) {
        console.error("Failed to load condition file:", e);
        alert("Could not load condition details.");
    }
};

window.showMonster = (name) => {
    const m = allMonsters.find(mon => mon.name === name);
    if (!m) return;
    
    const detailPanel = document.getElementById('monsterDetail');
    
    const formatSaves = (s) => s ? Object.entries(s).map(([k, v]) => `${k.toUpperCase()} +${v}`).join(', ') : '';
    const formatList = (l) => Array.isArray(l) ? l.join(', ') : l;

    detailPanel.innerHTML = `
        <div class="stat-block" style="background: #fdf1dc; padding: 20px; border: 1px solid #c5a16a; color: #222; font-family: 'Georgia', serif;">
            <h2 style="color: #8b0000; border-bottom: 2px solid #8b0000;">${m.name}</h2>
            <p style="font-style: italic;">${getFullSize(m.size)} ${getBaseType(m.type)}, ${getFullAlignment(m.alignment)}</p>
            <hr style="border: 1px solid #8b0000;">
            <p><strong>Armor Class:</strong> ${getAC(m.ac)}</p>
            <p><strong>Hit Points:</strong> ${m.hp?.average || '—'} (${m.hp?.formula || '—'})</p>
            <p><strong>Speed:</strong> ${Object.entries(m.speed || {}).map(([k, v]) => `${k} ${v} ft.`).join(', ')}</p>
            <hr style="border: 1px solid #8b0000;">
            <div style="display: flex; justify-content: space-around; font-weight: bold;">
                ${['str', 'dex', 'con', 'int', 'wis', 'cha'].map(s => `<div>${s.toUpperCase()}<br>${m[s]} (${Math.floor((m[s]-10)/2) >= 0 ? '+' : ''}${Math.floor((m[s]-10)/2)})</div>`).join('')}
            </div>
            <hr style="border: 1px solid #8b0000;">
            ${m.save ? `<p><strong>Saving Throws:</strong> ${formatSaves(m.save)}</p>` : ''}
            ${m.skill ? `<p><strong>Skills:</strong> ${Object.entries(m.skill).map(([k,v]) => `${k} +${v}`).join(', ')}</p>` : ''}
            ${m.resist ? `<p><strong>Damage Resistances:</strong> ${formatList(m.resist)}</p>` : ''}
            ${m.immune ? `<p><strong>Damage Immunities:</strong> ${formatList(m.immune)}</p>` : ''}
            ${m.conditionImmune ? `<p><strong>Condition Immunities:</strong> ${formatList(m.conditionImmune)}</p>` : ''}
            <p><strong>Senses:</strong> ${m.senses?.join(', ') || '—'}, Passive Perception ${m.passive || '—'}</p>
            <p><strong>Languages:</strong> ${m.languages?.join(', ') || '—'}</p>
            <p><strong>Challenge:</strong> ${getCR(m.cr)}</p>
            <hr style="border: 1px solid #8b0000;">
            
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px;">
                <div>
                    ${m.trait ? `<h3>Traits</h3>${renderEntries(m.trait)}` : ''}
                    ${m.action ? `<h3>Actions</h3>${renderEntries(m.action)}` : ''}
                </div>
                <div>
                    ${m.bonus ? `<h3>Bonus Actions</h3>${renderEntries(m.bonus)}` : ''}
                    ${m.legendary ? `<h3>Legendary Actions</h3>${renderEntries(m.legendary)}` : ''}
                </div>
            </div>
        </div>
    `;
};

document.addEventListener('DOMContentLoaded', () => {
    let debounceTimer;
    const search = document.getElementById('monsterSearch');
    if (search) {
        search.addEventListener('input', (e) => {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => window.filterMonsters(), 250);
        });
    }
    const cr = document.getElementById('crFilter');
    if (cr) {
        cr.addEventListener('change', window.filterMonsters);
    }
    init();
});