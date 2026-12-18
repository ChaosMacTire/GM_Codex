/**
 * Whispers & Narrative Secret Management Logic
 */

import { supabaseClient as supabase } from '../supabaseClient.js';

let allPartyMembers = [];
let campaignWhispers = [];
let currentCampaignId = null;

document.addEventListener('DOMContentLoaded', async () => {
    window.sendWhisper = sendWhisper;
    window.deleteWhisper = deleteWhisper;
    await initializeWhisperSystem();
});

async function getGmUserId() {
    const { data: { user } } = await supabase.auth.getUser();
    return user ? user.id : null;
}

async function initializeWhisperSystem() {
    const gmId = await getGmUserId();
    if (!gmId) return;

    // Get active campaign id from sessionStorage first, fallback to DB query if needed
    currentCampaignId = sessionStorage.getItem('active_campaign_id');
    if (!currentCampaignId) {
        const { data: campaigns } = await supabase
            .from('campaigns')
            .select('id')
            .eq('user_id', gmId)
            .order('created_at', { ascending: false })
            .limit(1);

        if (campaigns && campaigns.length > 0) {
            currentCampaignId = campaigns[0].id;
            sessionStorage.setItem('active_campaign_id', currentCampaignId);
        }
    }

    // Fetch party members using gm_user_id and scoped strictly to the active campaign_id
    let partyQuery = supabase
        .from('party')
        .select('id, character_name, user_id')
        .eq('gm_user_id', gmId);

    if (currentCampaignId) {
        partyQuery = partyQuery.eq('campaign_id', currentCampaignId);
    }

    const { data: party, error } = await partyQuery;

    if (error) {
        console.error("Error fetching party members:", error);
    }

    allPartyMembers = party || [];
    renderRecipientDropdown();

    await fetchWhispersLog();
}

function renderRecipientDropdown() {
    const select = document.getElementById('whisper_recipient');
    if (!select) return;
    if (allPartyMembers.length === 0) {
        select.innerHTML = `<option value="">No party members found</option>`;
        return;
    }
    select.innerHTML = `<option value="">-- Choose Character --</option>` + allPartyMembers.map(p => `
        <option value="${p.id}" data-userid="${p.user_id || ''}">${p.character_name}</option>
    `).join('');
}

async function sendWhisper() {
    const gmId = await getGmUserId();
    if (!gmId) return alert("You must be logged in.");

    // Ensure we capture the latest active campaign ID from session storage
    currentCampaignId = sessionStorage.getItem('active_campaign_id') || currentCampaignId;
    if (!currentCampaignId) {
        alert("Please select or load a campaign first!");
        return;
    }

    const recipientSelect = document.getElementById('whisper_recipient');
    const textInput = document.getElementById('whisper_text');

    const recipientId = recipientSelect.value;
    const text = textInput.value.trim();
    if (!recipientId || !text) return alert("Please select a recipient and enter text.");

    const selectedOption = recipientSelect.options[recipientSelect.selectedIndex];
    const recipientName = selectedOption.text;
    const playerUserId = selectedOption.getAttribute('data-userid');

    const { error } = await supabase.from('campaign_whispers').insert([{
        gm_user_id: gmId,
        campaign_id: currentCampaignId,
        recipient_character_id: recipientId,
        recipient_name: recipientName,
        player_user_id: playerUserId && playerUserId !== 'null' ? playerUserId : null,
        whisper_text: text
    }]);

    if (error) {
        alert("Error sending whisper: " + error.message);
        return;
    }

    textInput.value = '';
    alert(`Whisper successfully sent to ${recipientName}!`);
    await fetchWhispersLog();
}

async function deleteWhisper(whisperId) {
    if (!confirm("Are you sure you want to delete this whisper log?")) return;

    const { error } = await supabase
        .from('campaign_whispers')
        .delete()
        .eq('id', whisperId);

    if (error) {
        alert("Error deleting whisper: " + error.message);
        return;
    }

    await fetchWhispersLog();
}

async function fetchWhispersLog() {
    const gmId = await getGmUserId();
    if (!gmId) return;

    currentCampaignId = sessionStorage.getItem('active_campaign_id') || currentCampaignId;
    let query = supabase.from('campaign_whispers').select('*').eq('gm_user_id', gmId);
    
    if (currentCampaignId) {
        query = query.eq('campaign_id', currentCampaignId);
    }

    const { data } = await query.order('created_at', { ascending: false });
    campaignWhispers = data || [];
    renderWhisperLog();
}

function renderWhisperLog() {
    const container = document.getElementById('whisper_log_container');
    if (!container) return;
    if (campaignWhispers.length === 0) {
        container.innerHTML = `<p style="color: #666; font-style: italic;">No whispers recorded for this campaign.</p>`;
        return;
    }
    container.innerHTML = campaignWhispers.map(w => {
        const dateStr = new Date(w.created_at).toLocaleString();
        return `
            <div class="whisper-card" style="position: relative; border: 1px solid var(--border-gold, #d3c4a9); padding: 10px; margin-bottom: 8px; border-radius: 4px; background: rgba(0,0,0,0.02);">
                <button onclick="window.deleteWhisper(${w.id})" style="position: absolute; top: 10px; right: 10px; background: none; border: none; color: #a94442; cursor: pointer; font-weight: bold; font-size: 1rem;" title="Delete Whisper">✕</button>
                <div class="whisper-meta" style="padding-right: 25px; font-size: 0.8rem; color: #887855;">Sent to: <strong>${w.recipient_name}</strong> • ${dateStr}</div>
                <p style="margin: 6px 0 0 0; font-size: 0.9rem;">🕊️ "${w.whisper_text}"</p>
            </div>
        `;
    }).join('');
}