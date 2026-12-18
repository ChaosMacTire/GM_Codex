const schoolColors = {
    "Abjuration": "#3498db", "Conjuration": "#2ecc71", "Divination": "#9b59b6",
    "Enchantment": "#e67e22", "Evocation": "#e74c3c", "Illusion": "#f1c40f",
    "Necromancy": "#7f8c8d", "Transmutation": "#2c3e50"
};

document.addEventListener('DOMContentLoaded', () => {
    // 1. Initialize the list if we are on the spells page
    const spellContainer = document.getElementById('spellList');
    if (spellContainer) {
        fetchSpells().then(() => {
            // 2. PERSISTENCE: After the list is successfully fetched/rendered, 
            // check for the saved spell
            const savedUrl = localStorage.getItem('lastSelectedSpellUrl');
            if (savedUrl) {
                // Use a small delay to ensure the DOM elements (the list items) 
                // are finished rendering before we attempt to find/select the spell
                setTimeout(() => {
                    getSpellDetails(savedUrl);
                }, 100);
            }
        });
    }

    // 3. Search listener
    const searchInput = document.getElementById('searchInput');
    if (searchInput) {
        searchInput.addEventListener('input', handleSearch);
    }
});

// 1. Fetch only the master list (names and URLs)
async function fetchSpells() {
    const list = document.getElementById('spellList');
    list.innerHTML = 'Loading Compendium...';

    try {
        const res = await fetch('https://www.dnd5eapi.co/api/spells');
        const data = await res.json();
        window.allSpells = data.results; 
        renderList(window.allSpells);
    } catch (e) {
        list.innerHTML = "Error loading spells.";
        console.error(e);
    }
}

// 2. Fetch full details only when filtering or clicking
async function getFullDetails(spellUrl) {
    const res = await fetch(`https://www.dnd5eapi.co${spellUrl}`);
    return await res.json();
}

// 3. Updated Filter
window.filterSpells = async (level) => {
    const list = document.getElementById('spellList');
    list.innerHTML = 'Filtering...';

    if (level === 'all') {
        renderList(window.allSpells);
        return;
    }

    try {
        const res = await fetch(`https://www.dnd5eapi.co/api/spells?level=${level}`);
        const data = await res.json();
        renderList(data.results);
    } catch (e) {
        list.innerHTML = "Error filtering.";
    }
};

function handleSearch(e) {
    const term = e.target.value.toLowerCase();
    const filtered = window.allSpells.filter(s => s.name.toLowerCase().includes(term));
    renderList(filtered);
}

function renderList(spells) {
    const list = document.getElementById('spellList');
    list.innerHTML = '';
    spells.forEach(spell => {
        const div = document.createElement('div');
        div.className = 'spell-item';
        div.style.cursor = 'pointer';
        div.innerText = spell.name;
        div.onclick = () => getSpellDetails(spell.url);
        list.appendChild(div);
    });
}

async function getSpellDetails(url) {
    const display = document.getElementById('spellDisplay');
    display.innerHTML = 'Loading...';
    const spell = await getFullDetails(url);
    showSpellDetails(spell);
}

function showSpellDetails(spell) {
    // PERSISTENCE: Store the URL whenever we successfully show a spell
    localStorage.setItem('lastSelectedSpellUrl', spell.url);

    const display = document.getElementById('spellDisplay');
    const schoolName = spell.school ? spell.school.name : 'None';
    const color = schoolColors[schoolName] || '#8c7355';

    display.innerHTML = `
        <div class="spell-content-wrapper">
            <h2 style="color: var(--accent-crimson); font-family: 'Cinzel', serif; margin-top: 0;">${spell.name}</h2>
            <p><strong>Level:</strong> ${spell.level === 0 ? 'Cantrip' : spell.level} | <strong>School:</strong> <span style="color:${color};">●</span> ${schoolName}</p>
            <p><strong>Casting Time:</strong> ${spell.casting_time}</p>
            <p><strong>Range:</strong> ${spell.range}</p>
            <p><strong>Duration:</strong> ${spell.duration}</p>
            <hr style="border: 0; border-top: 1px solid #ccc; margin: 15px 0;">
            <p style="line-height: 1.6;">${spell.desc.join('<br><br>')}</p>
            ${spell.higher_level ? `<p style="margin-top: 15px;"><strong>At Higher Levels:</strong> ${spell.higher_level.join('<br>')}</p>` : ''}
        </div>
    `;
}