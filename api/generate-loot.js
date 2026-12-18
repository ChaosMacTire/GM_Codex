// Express.js backend example endpoint
app.post('/api/generate-loot', async (req, res) => {
    try {
        const { monsterName, cr, itemCatalog } = req.body;

        const prompt = `You are a D&D 5e Dungeon Master assistant. A party has just defeated a "${monsterName}" (CR ${cr}). 
        Generate a realistic loot drop for this creature. 
        - For weak or mundane creatures, include junk items, broken gear, or monster parts (like claws/hide) alongside a specific gold piece value (e.g., "5 cp" or "2 gp").
        - For stronger creatures, you can draw from standard items or valuable trade goods.
        - Cross-reference this existing item catalog if applicable: ${JSON.stringify(itemCatalog)}.
        
        Return ONLY a JSON object with an array called "items", structured like this:
        [
          { "name": "Item Name", "type": "Junk/Weapon/Consumable/Currency", "value": "10 gp", "description": "Brief lore or physical description." }
        ]`;

        // Make your call to Gemini or your AI provider here...
        // Parse the response JSON and send it back to the client:
        res.json({ items: parsedAiItems });

    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});