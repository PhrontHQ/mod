#!/usr/bin/env node
// Prints hyphenated UUIDv7s using mod's own generator.
// Usage: node generateUUIDv7 [count]
//   node generateUUIDv7      -> 1 UUID
//   node generateUUIDv7 10   -> 10 UUIDs, 1 ms apart, so they sort in order
const { generate } = require("../../core/uuid");

const count = Math.max(1, parseInt(process.argv[2], 10) || 1);
const start = Date.now();
for (let i = 0; i < count; i++) {
    console.log(generate(new Date(start + i), true));
}