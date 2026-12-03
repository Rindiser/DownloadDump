'use strict';
// Builds a de-duplicated "ID<TAB>Name" list of people (collectors and
// identifiers) from a DarwinCore occurrence file.
//
// Usage: node src/utils/personID/personID.js [collectionName]
// Without an argument, entry 3 of fileListNhm is used.

const readline = require('readline');
const fs = require('fs');
const path = require('path');
const prodOrTest = require('../../prodOrTest');

const dataPath = 'src/data/renamed/nhm/';
const outFileName = 'Person&ID';
const defaultFileIndex = 3;

const requiredColumns = ['recordedBy', 'recordedById', 'identifiedBy', 'identifiedById'];

// Name fields can hold several people separated by "," or "|" (DwC convention);
// ID fields use the same separators in the same order.
const splitList = (value) => (value || '').split(/[|,]/).map((s) => s.trim());

// Adds every id -> name pair from one name/id field pair to the map.
// Pairs are only added when the number of names and ids match,
// so a name is never attached to the wrong ID.
const addPairs = (people, namesField, idsField) => {
    if (!idsField || !idsField.trim()) return;
    const names = splitList(namesField);
    const ids = splitList(idsField);
    if (names.length !== ids.length) return;
    ids.forEach((id, i) => {
        if (id && names[i]) people.set(id, names[i]);
    });
};

const getCollectionName = () => {
    if (process.argv[2]) return process.argv[2];
    const fileList = require(path.join(prodOrTest(), '/utils/fileListNhm'));
    const entry = fileList[defaultFileIndex];
    if (!entry || !entry.name) {
        throw new Error(`fileListNhm has no entry at index ${defaultFileIndex}`);
    }
    return entry.name;
};

const getNamesID = (folder, collectionName) => {
    const occurrenceFile = path.join(folder, collectionName + '_occurrence.txt');
    console.log('Reading ' + occurrenceFile);
    if (!fs.existsSync(occurrenceFile)) {
        console.error(`File not found: ${occurrenceFile}`);
        process.exitCode = 1;
        return;
    }

    const readInterface = readline.createInterface({
        input: fs.createReadStream(occurrenceFile),
        crlfDelay: Infinity,
    });

    const people = new Map();
    let index = null;
    let aborted = false;

    readInterface.on('line', (line) => {
        if (aborted) return;
        const columns = line.split('\t');
        if (index === null) {
            // header row
            index = {};
            const missing = [];
            for (const col of requiredColumns) {
                index[col] = columns.indexOf(col);
                if (index[col] === -1) missing.push(col);
            }
            if (missing.length) {
                console.error(`Missing column(s) in ${occurrenceFile}: ${missing.join(', ')}`);
                process.exitCode = 1;
                aborted = true;
                readInterface.close();
            }
            return;
        }
        addPairs(people, columns[index.recordedBy], columns[index.recordedById]);
        addPairs(people, columns[index.identifiedBy], columns[index.identifiedById]);
    }).on('close', () => {
        if (aborted) return;
        let output = '';
        for (const [id, name] of people) {
            output += id + '\t' + name + '\n';
        }

        const outFile = path.join(folder, outFileName + '.txt');
        const writeStream = fs.createWriteStream(outFile);
        writeStream.on('error', (err) => {
            console.error(`There is an error writing the file ${outFile} => ${err}`);
            process.exitCode = 1;
        });
        writeStream.on('finish', () => {
            console.log(`Wrote ${people.size} people to ${outFile}`);
        });
        writeStream.end(output);
    });
};

getNamesID(dataPath, getCollectionName());
