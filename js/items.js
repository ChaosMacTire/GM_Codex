/**
 * Items Compendium Logic - Supabase Version
 */

import { supabaseClient as supabase } from '../supabaseClient.js';

let allItems = [];
let allTables = { data: [] };

// Smart currency formatter that handles direct Gold or Copper conversions safely
const formatItemValue = (item) => {
    let totalCopper = 0;

    if (item.value_gp !== undefined && item.value_gp !== null) {
        totalCopper = Number(item.value_gp) * 100;
    } else if (item.value !== undefined && item.value !== null) {
        totalCopper = Number(item.value);
    } else {
        const r = (item.rarity || 'common').toLowerCase();
        if (r.includes('uncommon')) return '100 gp';
        if (r.includes('rare')) return '500 gp';
        if (r.includes('very rare')) return '5,000 gp';
        if (r.includes('legendary')) return '25,000 gp';
        return '10 gp';
    }

    if (totalCopper === 0) return '0 gp';
    if (totalCopper < 10) return Math.round(totalCopper) + ' cp';
    if (totalCopper < 100) {
        const sp = totalCopper / 10;
        return (sp % 1 === 0 ? sp : sp.toFixed(1)) + ' sp';
    }
    
    const gp = totalCopper / 100;
    return gp.toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' gp';
};

// Fixed to prevent treating GP as CP and accurately abbreviate large numbers
const formatCurrencyAbbreviated = (item) => {
    let totalCopper = 0;
    
    if (item.value_gp !== undefined && item.value_gp !== null) {
        totalCopper = Number(item.value_gp) * 100;
    } else if (item.value !== undefined && item.value !== null) {
        totalCopper = Number(item.value);
    } else {
        return '';
    }

    if (totalCopper === 0) return '0 gp';
    if (totalCopper < 10) return Math.round(totalCopper) + ' cp';
    if (totalCopper < 100) return (totalCopper / 10) + ' sp';
    
    const num = totalCopper / 100;
    if (num < 1000) return num.toLocaleString('en-US') + ' gp';
    if (num < 1000000) return (num / 1000).toFixed(1).replace(/\.0$/, '') + 'k gp';
    return (num / 1000000).toFixed(1).replace(/\.0$/, '') + 'm gp';
};

// --- 1. Helpers & Parsers ---
function debounce(func, timeout = 200) {
    let timer;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => { func.apply(this, args); }, timeout);
    };
}

const ITEM_TYPES = {
    'P': 'Potion',
    'W': 'Wondrous Item',
    'RG': 'Ring',
    'RD': 'Rod',
    'ST': 'Staff',
    'WD': 'Wand',
    'A': 'Ammunition',
    'M': 'Melee Weapon',
    'R': 'Ranged Weapon',
    'LA': 'Light Armor',
    'MA': 'Medium Armor',
    'HA': 'Heavy Armor',
    'S': 'Shield',
    'G': 'Adventuring Gear',
    'TG': 'Trade Good',
    '$': 'Treasure'
};

function parseMarkup(text) {
    if (!text) return '';
    return text
        .replace(/{@dice (.*?)}/g, '$1')
        .replace(/{@item (.*?)(?:\|.*?)?}/g, '<span class="item-popup-link" data-item="$1" style="cursor:pointer; color:var(--gold-bright); text-decoration:underline;"><strong>$1</strong></span>')
        .replace(/{@i (.*?)(?:\|.*?)?}/g, '<span class="item-popup-link" data-item="$1" style="cursor:pointer; color:var(--gold-bright); text-decoration:underline;"><em>$1</em></span>')
        .replace(/{@status (.*?)}/g, '<em>$1</em>')
        .replace(/{@condition (.*?)}/g, '<strong>$1</strong>')
        .replace(/{@chance (.*?)}/g, '$1% chance')
        .replace(/{@sense (.*?)(?:\|.*?)?}/g, '<strong>$1</strong>')
        .replace(/{@skill (.*?)}/g, '<span class="skill-link" style="color:var(--gold-bright); font-weight:bold;">$1</span>')
        .replace(/{@creature (.*?)(?:\|.*?)?}/g, '<span class="creature-link"><strong>$1</strong></span>')
        .replace(/{@italic (.*?)}/g, '<em>$1</em>')
        .replace(/{@note (.*?)}/g, '<div class="compendium-note" style="border-left: 3px solid var(--gold-bright); padding-left: 10px; margin: 10px 0; font-style: italic; color: var(--text-color, #e0d0a7);"><strong>Note:</strong> $1</div>')
        .replace(/{@table (.*?)\|(.*?)\|(.*?)}/g, (match, tableName, source, subcategory) => {
            return `<span class="table-popup" data-table-name="${tableName.trim()}" data-source="${source.trim()}" style="cursor:pointer; color:var(--gold-bright); text-decoration:underline;">${tableName.trim()}</span>`;
        })
        .replace(/(\d+)\s{@table (.*?)(?:\|.*?)*}/g, (match, p1, p2) => {
            const rawName = p2.includes(';') ? p2.split(';')[1] : p2;
            const displayName = rawName.replace(/properties/gi, '').trim();
            return `<span class="table-popup" data-table="${p2.trim()}" style="cursor:pointer; color:var(--gold-bright); text-decoration:underline;">${p1} ${displayName.toLowerCase()}</span>`; 
        })
        .replace(/{@filter (.*?)\|(.*?)\|(.*?)}/g, '<em>$1</em>') 
        .replace(/{@dc (\d+)}/g, '<strong>DC $1</strong>')
        .replace(/{@damage (.*?)}/g, '$1')
        .replace(/{@atk mw}/g, 'Melee Weapon Attack:')
        .replace(/{@spell (.*?)(?:\|.*?)?}/g, '<span class="spell-popup" data-spell="$1" style="cursor:pointer; color:var(--gold-bright); text-decoration:underline;"><em>$1</em></span>')
        .replace(/{@h}/g, '<strong>Hit:</strong> ')
        .replace(/{@hit (\d+)}/g, '+$1')
        .replace(/{@recharge\s?(\d+)}/g, ' (Recharge $1–6)')
        .replace(/{@book (.*?)(?:\|.*?)?}/g, '<em>$1</em>')
        .replace(/{@quickref (.*?)(?:\|.*?)?}/g, '<strong>$1</strong>')
        .replace(/{@action (.*?)(?:\|+.*?)*}/g, '<strong>$1</strong>')
        .replace(/{@variantrule (.*?)(?:\|+.*?)*}/g, '<em>Variant Rule: $1</em>')
        .replace(/{#itemEntry (.*?)(?:\|.*?)?}/gi, (match, itemName) => {
            const nestedItem = allItems.find(i => i.name.toLowerCase() === itemName.toLowerCase().trim());
            if (nestedItem && nestedItem.entries) {
                return `<div class="nested-item" style="margin: 10px 0; padding-left: 10px; border-left: 2px solid var(--gold-dim, #b89855);">
                            <strong>${nestedItem.name}</strong><br>
                            ${nestedItem.entries.map(e => renderEntries(e)).join('')}
                        </div>`;
            }
            return `<strong>${itemName}</strong>`;
        });
}

function findTableByCaption(obj, targetName) {
    if (!obj) return null;
    
    if (obj.type === 'table' && obj.caption) {
        const caption = obj.caption.toLowerCase().trim();
        const target = targetName.toLowerCase().trim();
        if (caption === target || caption.includes(target) || target.includes(caption)) {
            return obj;
        }
    }
    
    if (obj.entries && Array.isArray(obj.entries)) {
        for (const entry of obj.entries) {
            const result = findTableByCaption(entry, targetName);
            if (result) return result;
        }
    }
    
    return null;
}

function renderEntries(entry) {
    if (!entry) return '';
    if (typeof entry === 'string') return `<p>${parseMarkup(entry)}</p>`;
    let html = '';
    if (entry.type === 'list') {
        html += `<ul>${entry.items.map(i => `<li>${renderEntries(i)}</li>`).join('')}</ul>`;
    } else if (entry.type === 'table') {
        html += `<table border="1" style="width:100%; border-collapse: collapse; margin: 10px 0;">
            ${entry.colLabels ? `<thead><tr>${entry.colLabels.map(l => `<th>${l}</th>`).join('')}</tr></thead>` : ''}
            <tbody>${entry.rows.map(r => `<tr>${r.map(c => `<td>${(typeof c === 'object' && c.entry) ? renderEntries(c.entry) : parseMarkup(String(c))}</td>`).join('')}</tr>`).join('')}</tbody>
        </table>`;
    } else if (entry.type === 'entries' || entry.entries) {
        if (entry.name) html += `<p><strong>${entry.name}.</strong> ${entry.entry ? renderEntries(entry.entry) : ''}</p>`;
        if (entry.entries) html += entry.entries.map(e => renderEntries(e)).join('');
        if (entry.entry) html += renderEntries(entry.entry);
    } else if (entry.entry) {
        html += `<p>${parseMarkup(entry.entry)}</p>`;
    } else if (entry.name) {
        html += `<p><strong>${entry.name}</strong></p>`;
    }
    return html;
}

// --- 2. Core UI Logic ---
function showItem(name) {
    const safeName = (name || '').toLowerCase().trim();
    const item = allItems.find(i => (i.name || '').toLowerCase().trim() === safeName);
    
    if (!item) {
        console.warn(`Item "${name}" not found`);
        return;
    }
    
    localStorage.setItem('lastSelectedItem', item.name);
    
    let detailsArr = [];
    
    // CHANGED: Use the new formatItemValue function to prevent crashes
    const valString = formatItemValue(item);
    if (valString && valString !== '0 gp') {
        detailsArr.push(`<strong>Value:</strong> ${valString}`);
    }

    const cleanType = (typeStr) => {
        if (!typeStr || typeStr.includes('|')) return 'Item';
        return typeStr.split(',').map(t => ITEM_TYPES[t.trim()] || t.trim()).join(', ');
    };

    let metaHtml = `<em>${cleanType(item.item_type)}</em>`;
    if (item.rarity) metaHtml += `, ${item.rarity}`;
    if (detailsArr.length > 0) metaHtml += ` | ${detailsArr.join(' | ')}`;

    let content = '';
    if (item.description) {
        try {
            const parsed = JSON.parse(item.description);
            if (Array.isArray(parsed)) {
                content = parsed.map(e => renderEntries(e)).join('');
            } else if (typeof parsed === 'object') {
                content = renderEntries(parsed);
            } else {
                content = parseMarkup(item.description);
            }
        } catch (e) {
            content = parseMarkup(item.description);
        }
    }
    
    const displayTarget = document.getElementById('itemDisplay') || 
                            document.getElementById('itemDetail') || 
                            document.getElementById('item-display');
                            
    if (displayTarget) {
        displayTarget.innerHTML = `
            <div class="item-content-wrapper">
                <h2>${item.name}</h2>
                <div class="meta" style="margin-bottom: 10px; color: var(--gold-dim, #b89855);">${metaHtml}</div>
                <hr style="border: 0; border-top: 1px solid var(--gold-dim, #b89855); margin-bottom: 15px;">
                ${content || '<p>No description available.</p>'}
            </div>`;
    } else {
        console.warn('Item display element not found');
    }
}

function renderSidebar(items) {
    const list = document.getElementById('itemList');
    if (!list) {
        console.warn('Item list element not found');
        return;
    }
    
    if (items.length === 0) {
        list.innerHTML = '<div class="item-entry"><div style="color: var(--gold-dim);">No items found</div></div>';
        return;
    }
    
    list.innerHTML = items.slice(0, 100).map(i => {
        const safeName = i.name.replace(/'/g, "\\'").replace(/"/g, '&quot;');
        
        // CHANGED: Use the corrected abbreviation function
        const value = formatCurrencyAbbreviated(i); 
        
        return `<div class="item-entry" onclick="window.showItem('${safeName}')">
            <div style="display:flex;justify-content:space-between;align-items:center;width:100%;">
                <span>${i.name.toUpperCase()}</span>
                ${value ? `<span style="font-size:0.8em;color:var(--gold-dim);white-space:nowrap;">${value}</span>` : ''}
            </div>
        </div>`;
    }).join('');
}

function filterItems() {
    const searchInput = document.getElementById('itemSearchInput');
    const rarityDropdown = document.getElementById('rarityFilter');
    if (!searchInput || !rarityDropdown) {
        return [];
    }
    
    const searchTerm = searchInput.value.toLowerCase().trim();
    const rarityVal = rarityDropdown.value;
    
    localStorage.setItem('itemSearchTerm', searchTerm);
    localStorage.setItem('itemRarityTerm', rarityVal);
    
    const filtered = allItems.filter(i => {
        const name = String(i.name || '').toLowerCase();
        const rawType = String(i.item_type || '').toLowerCase();
        const mappedTypeName = String(ITEM_TYPES[i.item_type] || '').toLowerCase();
        const rarity = String(i.rarity || 'common').toLowerCase();
        
        const matchesSearch = searchTerm === '' || 
            name.includes(searchTerm) || 
            rawType === searchTerm || 
            rawType.includes(searchTerm) || 
            mappedTypeName.includes(searchTerm);
            
        const matchesRarity = (rarityVal === 'All') || rarity === rarityVal.toLowerCase();
        
        return matchesSearch && matchesRarity;
    });
    
    renderSidebar(filtered);
    return filtered;
}

// --- 3. Event Listeners ---
document.addEventListener('click', async (e) => {
    // 1. Handle Item / Artifact Popups ({@i} or {@item})
    if (e.target.classList.contains('item-popup-link') || e.target.closest('.item-popup-link')) {
        const targetEl = e.target.closest('.item-popup-link') || e.target;
        const itemName = targetEl.getAttribute('data-item');
        if (!itemName) return;

        const foundItem = allItems.find(i => i.name.toLowerCase() === itemName.toLowerCase().trim());
        if (foundItem) {
            showItem(foundItem.name);
            return;
        }
    }

    // 2. Handle Spell Popups ({@spell})
    if (e.target.classList.contains('spell-popup') || e.target.closest('.spell-popup')) {
        const targetEl = e.target.closest('.spell-popup') || e.target;
        const spellName = targetEl.getAttribute('data-spell');
        if (!spellName) return;

        let spellData = null;
        try {
            const resp = await fetch('./data/spells/spells-phb.json');
            if (resp.ok) {
                const json = await resp.json();
                const allSpells = json.spell || [];
                spellData = allSpells.find(s => s.name.toLowerCase() === spellName.toLowerCase());
            }
        } catch (err) {
            console.warn('Could not load spell data:', err);
        }

        let modal = document.getElementById('spell-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'spell-modal';
            modal.className = 'codex-modal';
            modal.style.cssText = "position:fixed; top:10%; left:15%; width:70%; background:var(--bg-panel, #2d2925); color:var(--text-color, #e0d0a7); padding:25px; border:1px solid var(--gold-border, #d4af37); z-index:9999; max-height:80vh; overflow-y:auto; box-shadow: 0 0 20px rgba(0,0,0,0.8);";
            document.body.appendChild(modal);
        }

        if (spellData) {
            const entriesHtml = spellData.entries ? spellData.entries.map(e => renderEntries(e)).join('') : '';
            modal.innerHTML = `
                <button onclick="document.getElementById('spell-modal').style.display='none'" style="float:right; cursor:pointer; background:transparent; border:none; color:inherit; font-size: 1.2em;">✕ Close</button>
                <h3 style="margin-top:0; color:var(--gold-bright);">${spellData.name}</h3>
                <p><em>Level ${spellData.level} ${spellData.school} | Casting Time: ${spellData.time?.[0]?.number} ${spellData.time?.[0]?.unit} | Range: ${spellData.range?.distance?.amount || spellData.range?.type}</em></p>
                <hr style="border:0; border-top:1px solid var(--gold-border); margin:10px 0;">
                <div style="font-size: 0.95rem; line-height: 1.4;">${entriesHtml}</div>
            `;
        } else {
            modal.innerHTML = `
                <button onclick="document.getElementById('spell-modal').style.display='none'" style="float:right; cursor:pointer; background:transparent; border:none; color:inherit; font-size: 1.2em;">✕ Close</button>
                <h3 style="margin-top:0; color:var(--gold-bright);">${spellName}</h3>
                <p style="font-style:italic;">Detailed information for this spell could not be loaded.</p>
            `;
        }
        modal.style.display = 'block';
        return;
    }

    // 3. Handle Table Popups ({@table ...})
    if (e.target.classList.contains('table-popup') || e.target.closest('.table-popup')) {
        const targetEl = e.target.closest('.table-popup') || e.target;
        const attr = targetEl.getAttribute('data-table');
        const customTableName = targetEl.getAttribute('data-table-name');
        
        let searchName = '';
        if (attr) {
            searchName = attr.includes(';') ? attr.split(';').pop().trim() : attr.trim();
        } else if (customTableName) {
            searchName = customTableName.trim();
        }
        
        let foundTable = null;
        for (const entry of allTables.data) {
            foundTable = findTableByCaption(entry, searchName);
            if (foundTable) break;
        }

        let modal = document.getElementById('table-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'table-modal';
            modal.className = 'codex-modal';
            modal.style.cssText = "position:fixed; top:10%; left:15%; width:70%; background:var(--bg-panel, #2d2925); color:var(--text-color, #e0d0a7); padding:25px; border:1px solid var(--gold-border, #d4af37); z-index:9999; max-height:80vh; overflow-y:auto; box-shadow: 0 0 20px rgba(0,0,0,0.8);";
            document.body.appendChild(modal);
        }

        if (foundTable) {
            const headers = foundTable.colLabels ? `<thead><tr>${foundTable.colLabels.map(l => `<th style="padding:8px; border-bottom:1px solid var(--gold-border)">${l}</th>`).join('')}</tr></thead>` : '';
            const rows = foundTable.rows.map(r => `<tr>${r.map(c => `<td style="padding:6px; border-bottom:1px solid #444;">${parseMarkup(String(c))}</td>`).join('')}</tr>`).join('');
            
            modal.innerHTML = `
                <button onclick="document.getElementById('table-modal').style.display='none'" style="float:right; cursor:pointer; background:transparent; border:none; color:inherit; font-size: 1.2em;">✕ Close</button>
                <h3 style="margin-top:0; color:var(--gold-bright);">${foundTable.caption}</h3>
                <table style="width:100%; border-collapse: collapse; margin-top:10px; font-size: 0.9em;">
                    ${headers}
                    <tbody>${rows}</tbody>
                </table>`;
        } else {
            modal.innerHTML = `
                <button onclick="document.getElementById('table-modal').style.display='none'" style="float:right; cursor:pointer; background:transparent; border:none; color:inherit; font-size: 1.2em;">✕ Close</button>
                <h3 style="margin-top:0; color:var(--gold-bright);">${searchName}</h3>
                <p style="font-style:italic;">Table data could not be located in the current book registry.</p>
            `;
        }
        modal.style.display = 'block';
    }
});

// --- 4. Expose functions to global scope ---
window.showItem = showItem;
window.filterItems = filterItems;

// --- 5. Initialization ---
async function init() {
    try {
        console.log('Initializing items...');
        
        const { data, error } = await supabase
            .from('items')
            .select('*')
            .range(0, 4999) 
            .order('name');
        
        if (error) {
            console.error('❌ Error fetching items from Supabase:', error);
            const list = document.getElementById('itemList');
            if (list) {
                list.innerHTML = `<div class="item-entry"><div style="color: #ff6b6b; padding: 20px;">
                    <strong>Error loading items:</strong><br>
                    ${error.message}
                </div></div>`;
            }
            return;
        }
        
        allItems = data || [];
        console.log(`✅ Loaded ${allItems.length} items from Supabase`);
        
        if (allItems.length === 0) {
            return;
        }
        
        try {
            const [resDmg, resPhb] = await Promise.all([
                fetch('./data/book/book-dmg.json').catch(() => null),
                fetch('./data/book/book-phb.json').catch(() => null)
            ]);

            let combinedEntries = [];
            if (resDmg && resDmg.ok) {
                const dmgData = await resDmg.json();
                if (dmgData.data) combinedEntries.push(...dmgData.data);
            }
            if (resPhb && resPhb.ok) {
                const phbData = await resPhb.json();
                if (phbData.data) combinedEntries.push(...phbData.data);
            }
            allTables = { data: combinedEntries };
        } catch (e) {
            console.warn('⚠️ Could not load multi-book table data:', e);
        }
        
        const targetInspectItem = localStorage.getItem('targetItemInspect');
        if (targetInspectItem) {
            localStorage.removeItem('targetItemInspect');
        }

        const urlParams = new URLSearchParams(window.location.search);
        const urlSearchQuery = urlParams.get('search');

        const queryToUse = targetInspectItem || urlSearchQuery;

        // Force set the search input and OVERRIDE rarity to "All" if coming from a link
        const searchInput = document.getElementById('itemSearchInput');
        const rarityFilter = document.getElementById('rarityFilter');
        
        if (searchInput) {
            searchInput.value = queryToUse || localStorage.getItem('itemSearchTerm') || '';
        }
        if (rarityFilter) {
            if (queryToUse) {
                rarityFilter.value = 'All'; // Prevent rarity filters from hiding the linked item
            } else {
                rarityFilter.value = localStorage.getItem('itemRarityTerm') || 'All';
            }
        }
        
        // Execute the filter so the sidebar updates to show our searched item
        filterItems();
        
        setTimeout(() => {
            if (queryToUse) {
                // urlParams.get() is already decoded, so we just format it safely
                const safeSearch = queryToUse.toLowerCase().trim();
                
                // Find exact match first, fallback to partial match
                const matchedItem = allItems.find(i => {
                    const dbName = (i.name || '').toLowerCase().trim();
                    return dbName === safeSearch || dbName.includes(safeSearch);
                });

                if (matchedItem) {
                    console.log('✨ Auto-loading item:', matchedItem.name);
                    showItem(matchedItem.name);
                } else {
                    console.warn('⚠️ No matching item found for query:', queryToUse);
                    if (allItems.length > 0) showItem(allItems[0].name);
                }
                
                // Optional: Clean the URL so if you refresh the page, it doesn't keep force-searching
                window.history.replaceState({}, document.title, window.location.pathname);
                
            } else {
                const lastItem = localStorage.getItem('lastSelectedItem');
                if (lastItem) {
                    const safeLast = lastItem.toLowerCase().trim();
                    const itemExists = allItems.some(i => (i.name || '').toLowerCase().trim() === safeLast);
                    if (itemExists) {
                        showItem(lastItem);
                    } else if (allItems.length > 0) {
                        showItem(allItems[0].name);
                    }
                } else if (allItems.length > 0) {
                    showItem(allItems[0].name);
                }
            }
        }, 50);
        
        console.log('✅ Items initialization complete');
        
    } catch (e) {
        console.error("❌ Load error:", e);
    }
}

// --- 6. Set up event listeners ---
const searchEl = document.getElementById('itemSearchInput');
const rarityEl = document.getElementById('rarityFilter');

if (searchEl) {
    searchEl.addEventListener('input', debounce(filterItems, 300));
}

if (rarityEl) {
    rarityEl.addEventListener('change', filterItems);
}

// --- 7. Start the app ---
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}