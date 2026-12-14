#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const acorn = require('acorn');

function checkFunction(fn, inherited, file, errors) {
    const local = new Set(inherited);
    function isFn(n) {
        return n && (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression');
    }
    function collect(n) {
        if (!n || !n.type) return;
        if (isFn(n)) return;
        if (n.type === 'VariableDeclaration' && n.kind === 'const') {
            n.declarations.forEach(d => { if (d.id && d.id.type === 'Identifier') local.add(d.id.name); });
        }
        Object.keys(n).forEach(k => {
            const c = n[k];
            if (Array.isArray(c)) c.forEach(collect);
            else if (c && c.type) collect(c);
        });
    }
    collect(fn.body);
    function find(n) {
        if (!n || !n.type) return;
        if (isFn(n)) { checkFunction(n, local, file, errors); return; }
        const id = n.type === 'UpdateExpression' ? n.argument : (n.type === 'AssignmentExpression' ? n.left : null);
        if (id && id.type === 'Identifier' && local.has(id.name) && n.loc) {
            errors.push(file + ':' + n.loc.start.line + ' assigns const ' + id.name);
        }
        Object.keys(n).forEach(k => {
            const c = n[k];
            if (Array.isArray(c)) c.forEach(find);
            else if (c && c.type) find(c);
        });
    }
    find(fn.body);
}

function scan(code, file) {
    const ast = acorn.parse(code, { ecmaVersion: 2022, locations: true });
    const errors = [];
    function walk(n) {
        if (!n || !n.type) return;
        if (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression') {
            checkFunction(n, new Set(), file, errors);
            return;
        }
        Object.keys(n).forEach(k => {
            const c = n[k];
            if (Array.isArray(c)) c.forEach(walk);
            else if (c && c.type) walk(c);
        });
    }
    walk(ast);
    return errors;
}

const sample = scan('function f(){ const next = 1; next = 2; }', 'sample.js');
assert.strictEqual(sample.length, 1);
assert.ok(sample[0].indexOf('next') >= 0);

const root = path.join(__dirname, '..', 'dashboard');
const files = [];
function walkDir(dir) {
    fs.readdirSync(dir).forEach(name => {
        const full = path.join(dir, name);
        if (fs.statSync(full).isDirectory()) walkDir(full);
        else if (name.endsWith('.js')) files.push(full);
    });
}
walkDir(root);
const found = [];
files.forEach(full => {
    const code = fs.readFileSync(full, 'utf8');
    require('child_process').execFileSync(process.execPath, ['--check', full], { stdio: 'pipe' });
    scan(code, path.relative(root, full)).forEach(e => found.push(e));
});
assert.deepStrictEqual(found, [], found.join('\n'));
console.log('const-assign: dashboard scripts have no const reassignment');
