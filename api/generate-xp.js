export default async function handler(req, res) {
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method Not Allowed' });
    }

    try {
        const { notes } = req.body;
        const apiKey = process.env.GEMINI_API_KEY;

        // 1. Check if the API key is loading properly
        if (!apiKey) {
            return res.status(500).json({ error: 'CRITICAL: API Key is missing. Vercel cannot find your .env.local file.' });
        }

        const prompt = `You are a D&D 5e Game Master assistant. Analyze the following session notes. Suggest a total amount of XP to award the party based on monsters defeated, puzzles solved, and roleplay milestones. The party is generally light on the roleplaying aspect so that type of xp should also be light. Be brief and output ONLY the type of xp (combat, exploration, social) and the final XP number. Notes: ${notes}`;

        // Define the model name based on your valid model list
        const modelName = "gemini-3.5-flash";

        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ 
                contents: [{ parts: [{ text: prompt }] }] 
            })
        });

        // 2. Check if Google is rejecting the key or the model
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Google API Rejected the Request: ${errorText}`);
        }

        const data = await response.json();
        const suggestedXP = data.candidates[0].content.parts[0].text; 

        return res.status(200).json({ xp: suggestedXP });

    } catch (error) {
        console.error("Backend Error:", error);
        // 3. Send the exact error string back to the browser
        return res.status(500).json({ error: error.message });
    }
}