// Tests for assets/js/season.js: what is in season, and what a heart says.
// No DOM required. Run from the repo root: node --test
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Season = require('../../assets/js/season.js');

const SOURCE = JSON.parse(fs.readFileSync(
  path.join(__dirname, '..', '..', '_data', 'food', 'season_draft.json'), 'utf8'));
const FOODS = Object.entries(SOURCE.foods);
const at = (text) => Season.ukToday(new Date(text));

test('no heart ever opens on NO or NEARLY, any food, any day, in either length of year', () => {
  let asked = 0;
  [2027, 2028].forEach((year) => {
    for (let day = new Date(Date.UTC(year, 0, 1, 12)); day.getUTCFullYear() === year;
      day = new Date(day.getTime() + 864e5)) {
      const today = Season.ukToday(day);
      FOODS.forEach(([slug, food]) => {
        for (let month = 0; month < 12; month++) {
          if (!Season.isInSeason(food, month)) continue;
          const said = Season.answer(food, month, today, food.weeks);
          assert.ok(['YES', 'JUST', 'YES-ISH'].includes(said.verdict), `${slug} ${day.toISOString()} ${month}: ${said.verdict}`);
          assert.ok(said.line && said.question && said.hand >= 0 && said.hand < 360);
          asked++;
        }
      });
    }
  });
  assert.ok(asked > 100000);
});

test('the day is the one in the UK, whatever the clock says', () => {
  assert.strictEqual(at('2027-06-30T23:30:00Z').month, 6, 'half past midnight on 1 July, in summer time');
  assert.strictEqual(at('2027-12-31T23:30:00Z').month, 11);
  assert.deepStrictEqual(at('2028-12-31T12:00:00Z'), { month: 11, dayOfYear: 366, daysInYear: 366 });
});

test('week 52 takes the days left over', () => {
  assert.deepStrictEqual([1, 7, 8, 357, 358, 364, 365, 366].map(Season.weekOf), [1, 1, 2, 51, 52, 52, 52, 52]);
});

const mussels = { name: 'mussels', months: 'FFFF....FFFF', best: Array(12).fill('YES') };
const weeksOf = (verdict) => Array(52).fill([verdict, 'This week.']);

test('this month is answered from this week, and asks "yet?"', () => {
  const today = at('2027-01-10T12:00:00Z');
  const said = Season.answer(mussels, 0, today, weeksOf('JUST'));
  assert.deepStrictEqual([said.question, said.verdict, said.line], ['Is it mussels yet?', 'JUST', 'This week.']);
});

test('a week that says NO or NEARLY, or that has not loaded, gives way to the month', () => {
  const today = at('2027-09-01T12:00:00Z');
  [weeksOf('NO'), weeksOf('NEARLY'), null].forEach((weeks) => {
    const said = Season.answer(mussels, 8, today, weeks);
    assert.deepStrictEqual([said.question, said.verdict, said.line],
      ['Is it mussels in September?', 'YES', 'In season September to April.']);
  });
});

test('a stored month says so, and a run reads round the new year', () => {
  const pears = { name: 'pears', months: 'SS......FFFS', best: Array(12).fill('YES-ISH') };
  assert.strictEqual(Season.answer(pears, 1, at('2027-08-01T12:00:00Z'), null).line,
    'From storage. Fresh September to November.');
  assert.strictEqual(Season.freshRuns('F..........F'), 'December to January');
  assert.strictEqual(Season.freshRuns('..F..FF.....'), 'March and June to July');
  assert.strictEqual(Season.freshRuns('F'.repeat(12)), 'all year');
});

test('an all-year food counts only with the switch on, and never has a season', () => {
  const data = { foods: { mussels }, allYear: ['chicken'] };
  assert.strictEqual(Season.leadsInSeason(['chicken'], 0, false, data), false);
  assert.strictEqual(Season.leadsInSeason(['chicken'], 0, true, data), true);
  assert.strictEqual(Season.leadsInSeason(['mussels'], 5, true, data), false);
  assert.strictEqual(Season.leadsInSeason([], 0, true, data), false, 'a fish to avoid leaves no leads');
  assert.ok(SOURCE.allYear.every((slug) => !SOURCE.foods[slug]));
});
