const fs = require('fs');
const path = require('path');

const inputDir = path.join(__dirname, 'data', 'bestiary');
const outputFile = path.join(__dirname, 'data', 'master-bestiary.json');

function mergeBestiary() {
    const combinedData = [];
    
    // Read all files in the directory
    const files = fs.readdirSync(inputDir);

    files.forEach(file => {
        if (file.endsWith('.json')) {
            const filePath = path.join(inputDir, file);
            try {
                const content = JSON.parse(fs.readFileSync(filePath, 'utf8'));
                
                // If the file contains an array of monsters, push them all
                if (Array.isArray(content)) {
                    combinedData.push(...content);
                } 
                // If it's a single monster object, push the object
                else if (typeof content === 'object') {
                    combinedData.push(content);
                }
            } catch (err) {
                console.error(`Error processing ${file}:`, err.message);
            }
        }
    });

    // Write the combined array to a single file
    fs.writeFileSync(outputFile, JSON.stringify(combinedData, null, 2));
    console.log(`Successfully merged ${combinedData.length} entries into ${outputFile}`);
}

mergeBestiary();