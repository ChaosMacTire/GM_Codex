/**
 * js/auth.js
 * Authentication handler using Supabase OAuth and session state sync.
 */

import { supabaseClient } from '../supabaseClient.js';

document.addEventListener('DOMContentLoaded', async () => {
    const loginBtn = document.getElementById('loginBtn');
    const logoutBtn = document.getElementById('logoutBtn');

    // 1. Check existing session immediately on load
    try {
        const { data: { session }, error } = await supabaseClient.auth.getSession();
        if (error) console.error("Session check error:", error);
        
        if (session) {
            if (loginBtn) loginBtn.style.display = 'none';
            if (logoutBtn) logoutBtn.style.display = 'block';
        } else {
            if (loginBtn) loginBtn.style.display = 'block';
            if (logoutBtn) logoutBtn.style.display = 'none';
        }
    } catch (err) {
        console.error("Failed to retrieve auth session:", err);
    }

    // Handle Login
    if (loginBtn) {
        loginBtn.addEventListener('click', async () => {
            await supabaseClient.auth.signInWithOAuth({
                provider: 'google',
                options: { redirectTo: window.location.origin + window.location.pathname }
            });
        });
    }

    // Handle Logout
    if (logoutBtn) {
        logoutBtn.addEventListener('click', async () => {
            await supabaseClient.auth.signOut();
            sessionStorage.removeItem('active_campaign_id');
            window.location.reload();
        });
    }

    // Keep UI in sync with session changes across all pages
    supabaseClient.auth.onAuthStateChange((event, session) => {
        if (session) {
            if (loginBtn) loginBtn.style.display = 'none';
            if (logoutBtn) logoutBtn.style.display = 'block';
        } else {
            if (loginBtn) loginBtn.style.display = 'block';
            if (logoutBtn) logoutBtn.style.display = 'none';
        }
    });
});