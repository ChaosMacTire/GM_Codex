// Supabase Edge Function: ai-proxy
// Handles AI requests including store inventory generation, session XP calculation, and database-locked combat loot generation using Google Gemini (with multi-model fallback)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.7';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const { action } = body;

    // Initialize Supabase client for database access
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    // --- AI ACTIONS ROUTING ---

    // 1. Store Inventory Generator
    if (action === 'generate_store_inventory') {
      return await generateStoreInventory(supabaseClient, body);
    }

    // 2. Session XP Generator
    if (action === 'generate-xp') {
      const { notes } = body;
      
      if (!notes) {
        throw new Error("No session notes provided for XP calculation.");
      }

      const prompt = `
You are an expert Dungeon Master for D&D 5e.
Review the following session notes and determine an appropriate XP (Experience Points) reward per player.

IMPORTANT GROUP CONTEXT: 
My players are not very "roleplay heavy." Do not penalize them for a lack of deep roleplay. Focus their XP rewards primarily on combat, exploration, problem-solving, clever ideas, and campaign milestones.

Provide the final TOTAL XP per player then briefly summarize the XP breakdown (e.g., Combat, Exploration, Milestones).
Keep the response very concise so it fits nicely in a summary input field.

Session Notes:
${notes}
      `;

      const aiResponse = await callAI(prompt);

      // Return in { result: "..." } format expected by plot.js
      return new Response(
        JSON.stringify({ result: aiResponse.trim() }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 3. Combat Loot Generator (Strict Database Table Enforcement)
    if (action === 'generate_combat_loot' || action === 'generate-loot') {
      const { monster, monsterCR, availableItems } = body;
      
      // Use client-provided available items if passed, otherwise query database directly
      let dbItems = availableItems;
      if (!dbItems || dbItems.length === 0) {
        const { data, error } = await supabaseClient
          .from('items')
          // FIXED: Removed 'weight' to prevent 400/500 crash
          .select('name, rarity, value_gp, item_type') 
          .limit(2000);
        
        if (error) throw error;
        dbItems = data || [];
      }

      if (dbItems.length === 0) {
        throw new Error('No items found in the database to generate loot from.');
      }

      const prompt = `
You are an expert Dungeon Master for D&D 5e.
Review the defeated monster/encounter: "${monster || 'Enemy'}" (CR ${monsterCR || 0}).
Select 2-4 appropriate loot items strictly from the provided database items list below.

IMPORTANT RULES:
1. You MUST ONLY select items from the provided list. Do not invent, create, or alter any item names.
2. Avoid picking generic "Adventuring Gear" unless it specifically fits. Prefer specific weapons, potions, or components.
3. Return your selection strictly as a JSON array of strings containing the exact item names from the list.
Example response format: ["Potion of Healing", "Dagger"]

Available database items:
${dbItems.map((item, index) => `${index + 1}. "${item.name}" (${item.rarity || 'common'})`).join('\n')}
      `;

      const aiResponse = await callAI(prompt);

      // Clean up potential markdown wrappers
      let cleanedResponse = aiResponse.trim();
      if (cleanedResponse.startsWith('```json')) {
        cleanedResponse = cleanedResponse.replace(/^```json/, '').replace(/```$/, '').trim();
      } else if (cleanedResponse.startsWith('```')) {
        cleanedResponse = cleanedResponse.replace(/^```/, '').replace(/```$/, '').trim();
      }

      let itemNames = [];
      try {
        const parsed = JSON.parse(cleanedResponse);
        if (Array.isArray(parsed)) {
          itemNames = parsed.map(i => typeof i === 'string' ? i : i.name);
        }
      } catch (e) {
        itemNames = cleanedResponse.split('\n').map(line => line.replace(/^[-*•\d+.]\s*/, '').trim()).filter(Boolean);
      }

      // Filter against actual database items to guarantee 100% validity and remove duplicates
      const validItemNamesMap = new Map(dbItems.map(item => [item.name.toLowerCase(), item]));
      const uniqueNames = [];
      const seen = new Set();

      for (const name of itemNames) {
        const lower = name.toLowerCase().trim();
        if (validItemNamesMap.has(lower) && !seen.has(lower)) {
          seen.add(lower);
          uniqueNames.push(validItemNamesMap.get(lower).name);
        }
      }

      // Fallback if AI selection failed validation
      if (uniqueNames.length === 0 && dbItems.length > 0) {
        const randomItem = dbItems[Math.floor(Math.random() * dbItems.length)];
        uniqueNames.push(randomItem.name);
      }

      return new Response(
        JSON.stringify({ success: true, items: uniqueNames, result: JSON.stringify(uniqueNames) }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 4. Fallback for Unknown Actions
    return new Response(
      JSON.stringify({ error: 'Unknown action' }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
    );

  } catch (error) {
    console.error('Error in AI proxy:', error);
    return new Response(
      JSON.stringify({ success: false, error: error.message }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 500 }
    );
  }
});

async function generateStoreInventory(supabaseClient, params) {
  try {
    const { storeId, storeName, storeDescription, availableItems } = params;

    if (!availableItems || availableItems.length === 0) {
      throw new Error('No items available in the database');
    }

    const prompt = `
You are an expert D&D 5e shopkeeper who runs a ${storeName}.
Store description: ${storeDescription}

Your task is to select appropriate items from the available inventory to stock your store.
Select 10-15 items that are most appropriate for this type of store.

IMPORTANT RULES:
1. ONLY select items from the available items list provided below
2. DO NOT create or invent any items
3. Return ONLY the names of the items you select
4. Consider the store type, theme, and purpose when selecting items
5. Try to include items of varying rarities (mostly common, some uncommon, occasional rare)

Store type hints:
${getStoreHints(storeId)}

Available items (choose only from these):
${availableItems.map((item, index) => 
  `${index + 1}. "${item.name}" (${item.item_type}, ${item.rarity}, ${formatCurrencyForPrompt(item.value_gp)}, ${item.weight || 1} lbs)${item.description ? ` - ${item.description}` : ''}`
).join('\n')}

Return your selection as a JSON array of item names only.
Example response format: ["Item Name 1", "Item Name 2", "Item Name 3"]
`;

    const aiResponse = await callAI(prompt);
    
    let itemNames = [];
    try {
      const parsed = JSON.parse(aiResponse);
      if (Array.isArray(parsed)) {
        itemNames = parsed;
      } else if (parsed.items && Array.isArray(parsed.items)) {
        itemNames = parsed.items;
      } else if (parsed.names && Array.isArray(parsed.names)) {
        itemNames = parsed.names;
      }
    } catch (e) {
      const lines = aiResponse.split('\n');
      for (const line of lines) {
        const match = line.match(/["']([^"']+)["']/);
        if (match) {
          itemNames.push(match[1]);
        } else {
          const nameMatch = line.match(/^\s*\d+\.\s*["']?([^"']+)["']?/);
          if (nameMatch) {
            itemNames.push(nameMatch[1].trim());
          }
        }
      }
    }

    if (itemNames.length === 0) {
      console.log('No items parsed from AI response, using fallback keyword matching');
      const keywords = getStoreKeywords(storeId);
      const matchedItems = availableItems.filter(item => {
        const itemName = item.name.toLowerCase();
        const itemType = item.item_type.toLowerCase();
        return keywords.some(keyword => 
          itemName.includes(keyword.toLowerCase()) ||
          itemType.includes(keyword.toLowerCase())
        );
      });
      
      const count = Math.min(Math.floor(Math.random() * 5) + 8, matchedItems.length);
      const shuffled = matchedItems.sort(() => 0.5 - Math.random());
      itemNames = shuffled.slice(0, count).map(item => item.name);
    }

    const validItemNames = availableItems.map(item => item.name.toLowerCase());
    const filteredNames = itemNames.filter(name => {
      const nameLower = name.toLowerCase().trim();
      return validItemNames.some(validName => 
        validName.toLowerCase() === nameLower
      );
    });

    const uniqueNames = [];
    const seen = new Set();
    for (const name of filteredNames) {
      const lowerName = name.toLowerCase();
      if (!seen.has(lowerName)) {
        seen.add(lowerName);
        uniqueNames.push(name);
      }
    }

    if (uniqueNames.length === 0) {
      const shuffled = availableItems.sort(() => 0.5 - Math.random());
      const count = Math.min(10, shuffled.length);
      const randomItems = shuffled.slice(0, count);
      uniqueNames.push(...randomItems.map(item => item.name));
    }

    return new Response(
      JSON.stringify({ 
        success: true, 
        items: uniqueNames,
        count: uniqueNames.length,
        totalAvailable: availableItems.length
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Error generating store inventory:', error);
    return new Response(
      JSON.stringify({ success: false, error: error.message }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 500 }
    );
  }
}

function getStoreHints(storeId) {
  const hints = {
    'general': 'Sells everyday adventuring gear: backpacks, bedrolls, rations, torches, rope, tents, waterskins, basic tools, and survival equipment.',
    'blacksmith': 'Sells weapons (swords, axes, hammers), armor (plate, chainmail, shields), and metal goods. Focus on combat equipment and metal items.',
    'stables': 'Sells mounts (horses, ponies), riding equipment (saddles, bridles, barding), and animal care items (feed, horseshoes, grooming tools).',
    'tinkers': 'Sells tools, gadgets, locks, keys, spyglasses, scales, and mechanical items. Look for items related to crafting and mechanics.',
    'apothecaries': 'Sells potions (healing, antitoxin, alchemist\'s fire), oils, herbal remedies, and medical supplies. Focus on consumable magical and mundane healing items.',
    'bowyers': 'Sells bows (shortbow, longbow, crossbow), arrows, bolts, quivers, and archery equipment. Look for ranged weapons and ammunition.',
    'scribes': 'Sells books, spellbooks, parchment, ink, scrolls, quills, and writing materials. Focus on knowledge and writing-related items.',
    'tanners': 'Sells leather goods, light/medium armor (leather, studded leather, hide), pouches, belts, and crafted leather items.',
    'magic': 'Sells magical items: wands, staffs, rings, scrolls, potions, and wondrous items. Look for items with magical properties.',
    'jewelers': 'Sells gems (diamonds, rubies, pearls, sapphires), jewelry, necklaces, and precious items. Focus on valuable items for spell components and wealth.',
    'smugglers': 'Sells contraband: poisons, illegal substances, smuggled goods, lockpicks, disguises, and items that are hard to find elsewhere.',
    'pawn': 'Sells a varied assortment of random items, used goods, and miscellaneous items. Almost anything could be found here.'
  };
  
  return hints[storeId] || 'Sells items appropriate for this type of shop.';
}

function getStoreKeywords(storeId) {
  const keywordMap = {
    'general': ['backpack', 'bedroll', 'ration', 'torch', 'rope', 'tent', 'waterskin', 'gear', 'kit', 'pouch', 'clothes'],
    'blacksmith': ['sword', 'plate', 'shield', 'hammer', 'axe', 'armor', 'weapon', 'blade', 'mail', 'metal', 'chain', 'greatsword', 'battleaxe'],
    'stables': ['saddle', 'barding', 'feed', 'horseshoe', 'whip', 'bit', 'mount', 'horse', 'pony', 'bridle', 'reins'],
    'tinkers': ['tool', 'hook', 'kit', 'glass', 'spyglass', 'scale', 'lock', 'mechanism', 'tinker', 'clockwork', 'gear'],
    'apothecaries': ['potion', 'acid', 'antitoxin', 'oil', 'poison', 'herbal', 'medicine', 'healing', 'alchemist', 'poultice'],
    'bowyers': ['bow', 'arrow', 'bolt', 'quiver', 'crossbow', 'fletch', 'ranged', 'shortbow', 'longbow', 'hand crossbow'],
    'scribes': ['book', 'parchment', 'ink', 'scroll', 'pen', 'journal', 'spellbook', 'quill', 'tome', 'paper'],
    'tanners': ['leather', 'hide', 'pouch', 'belt', 'bracer', 'strap', 'skin', 'studded', 'armor', 'boots'],
    'magic': ['wand', 'staff', 'ring', 'scroll', 'potion', 'arcane', 'enchanted', 'magical', 'spell', 'charm'],
    'jewelers': ['gem', 'diamond', 'ruby', 'pearl', 'sapphire', 'necklace', 'jewel', 'precious', 'emerald', 'amethyst'],
    'smugglers': ['poison', 'stolen', 'lockpick', 'dagger', 'disguise', 'contraband', 'illegal', 'thieves', 'dark'],
    'pawn': ['varied', 'assorted', 'random', 'used', 'miscellaneous', 'secondhand', 'pawn', 'trinket']
  };
  
  return keywordMap[storeId] || ['item'];
}

async function callAI(prompt) {
  const apiKey = Deno.env.get('AI_API_KEY');
  if (!apiKey) {
    throw new Error('Google AI API key not configured');
  }

  const fallbackModels = [
    'gemini-3.7-flash',
    'gemini-3.6-flash',
    'gemini-3.5-flash',
    'gemini-2.5-flash',
    'gemini-flash-latest',
    'gemini-pro-latest'
  ];

  const fullPrompt = `System Instruction: You are a helpful assistant for Dungeons & Dragons 5e. Follow all instructions carefully. Return only the requested information without additional conversational filler.\n\nUser Prompt:\n${prompt}`;

  let lastError = null;

  for (const model of fallbackModels) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: fullPrompt }] }],
          generationConfig: { temperature: 0.7, maxOutputTokens: 1500 }
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`API error (${response.status}): ${errorText}`);
      }

      const data = await response.json();
      if (data.candidates && data.candidates.length > 0) {
        return data.candidates[0].content.parts[0].text;
      } else {
        throw new Error('No content returned from Google AI');
      }

    } catch (error) {
      lastError = error;
    }
  }

  throw new Error(`All fallback models failed. Last error: ${lastError?.message || 'Unknown error'}`);
}

function formatCurrencyForPrompt(v) {
  if (v === undefined || v === null || v === 0) return '0 gp';
  const totalCopper = Number(v);
  if (totalCopper < 10) return totalCopper + ' cp';
  if (totalCopper < 100) {
    const spVal = totalCopper / 10;
    return (spVal % 1 === 0 ? spVal : spVal.toFixed(1)) + ' sp';
  }
  const goldVal = totalCopper / 100;
  return goldVal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' gp';
}