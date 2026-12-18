// File: config.js
const SUPABASE_URL = 'https://tkabntfjgycwbswushly.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable__RZlqMi8nYsgFbmNkhAgQw_PF953YXI';

// Remove 'const' here. We are assigning to the global variable 
// created by the script tag in your HTML.
supabase = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);