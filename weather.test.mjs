import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const html = readFileSync('site.html', 'utf8');

test('every itinerary day has a live weather control', () => {
  for (const day of ['4','5','6','7','8','9','10','11','12','13','14','15','16','17']) {
    assert.ok(html.includes(`data-weather-day="${day}"`), 'Missing weather button for day '+day);
    assert.ok(html.includes(`id="weather-detail-${day}"`), 'Missing weather detail for day '+day);
  }
  assert.match(html, /class="weather-toggle"/);
  assert.match(html, /\.weather-detail \{/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /<symbol id="i-sun"/);
  assert.match(html, /<use href="#i-clock"\/><\/svg><\/span>/);
  assert.ok(!/<div class="date"><button/.test(html), 'Weather button must not sit inside the date div');
  assert.match(html, /DEC \u00b7 Together<\/div><button aria-expanded="false" class="weather-toggle"/);
  assert.match(html, /style="display:none" xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  assert.ok(!/[☀🌤⛅☁🌫🌦🌧🌨⛈🌡⏳🗓]|[\u{1F000}-\u{1FAFF}]/u.test(html), 'Emoji icons remain');
});

function weatherNode(day) {
  return {
    dataset: { weatherDay: String(day) }, events: {}, hidden: true, innerHTML: '', textContent: '',
    parts: {},
    addEventListener(type,fn) { this.events[type] = fn; },
    getAttribute() { return 'false'; },
    setAttribute(key,value) { this[key] = value; },
    querySelector(key) {
      this.parts[key] ??= { textContent: '', innerHTML: '' };
      return this.parts[key];
    }
  };
}

test('weather controls fetch the day and location forecast and expand with detail', async () => {
  const source = html.match(/\/\/ Day weather forecasts\.[\s\S]*?\/\/ End day weather forecasts\./)?.[0];
  assert.ok(source, 'Missing weather script');
  const buttons = { 5: weatherNode(5), 8: weatherNode(8), 16: weatherNode(16) };
  const details = Object.fromEntries(Object.keys(buttons).map(day => ['weather-detail-'+day, weatherNode(day)]));
  const urls = [];
  const document = {
    querySelectorAll: () => Object.values(buttons),
    getElementById: key => details[key]
  };
  const fetch = url => {
    urls.push(url);
    return Promise.resolve({ json: () => Promise.resolve({
      daily: { weather_code: [61], temperature_2m_max: [29.4], temperature_2m_min: [22.1], precipitation_probability_max: [70], wind_speed_10m_max: [18.2] },
      hourly: {
        time: ['2026-12-05T05:00','2026-12-05T09:00','2026-12-05T14:00','2026-12-05T20:00'],
        temperature_2m: [22.5, 26.0, 29.1, 24.4],
        precipitation_probability: [40, 55, 70, 30],
        weather_code: [61, 2, 61, 1]
      }
    }) });
  };
  runInNewContext(source, { document, fetch });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.ok(urls.some(url => url.includes('api.open-meteo.com') && url.includes('7.957') && url.includes('start_date=2026-12-05')), 'No Sigiriya fetch');
  assert.ok(urls.some(url => url.includes('6.802') && url.includes('start_date=2026-12-08')), 'No Horton Plains fetch');
  assert.ok(urls.some(url => url.includes('7.211') && url.includes('start_date=2026-12-16')), 'No Negombo fetch');
  const button = buttons[5];
  assert.match(button.parts['.weather-icon'].innerHTML, /#i-rain/);
  assert.match(button.parts['.weather-summary'].textContent, /Rain · 29°\/22° · rain 70%/);
  button.events.click();
  assert.equal(button['aria-expanded'], 'true');
  assert.equal(details['weather-detail-5'].hidden, false);
  assert.match(details['weather-detail-5'].innerHTML, /Sigiriya · 05 Dec/);
  assert.match(details['weather-detail-5'].innerHTML, /Morning/);
  assert.match(details['weather-detail-5'].innerHTML, /Midday/);
  assert.match(details['weather-detail-5'].innerHTML, /Evening/);
  assert.match(details['weather-detail-5'].innerHTML, /rain 70%/);
  assert.match(details['weather-detail-5'].innerHTML, /wind up 18 km\/h/);
});

test('forecast failures show a fallback without breaking the page', async () => {
  const source = html.match(/\/\/ Day weather forecasts\.[\s\S]*?\/\/ End day weather forecasts\./)?.[0];
  assert.ok(source, 'Missing weather script');
  const button = weatherNode(5), detail = weatherNode(5);
  const document = { querySelectorAll: () => [button], getElementById: () => detail };
  const fetch = () => Promise.resolve({ json: () => Promise.resolve({ error: true, reason: 'out of range' }) });
  runInNewContext(source, { document, fetch });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.match(button.parts['.weather-icon'].innerHTML, /#i-calendar/);
  assert.match(button.parts['.weather-summary'].textContent, /Forecast available closer to the date/);
});
