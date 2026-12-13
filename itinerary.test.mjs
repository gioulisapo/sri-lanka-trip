import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext, Script } from 'node:vm';
import worker from './worker.mjs';

const page = async () => (await worker.fetch(new Request('https://trip.example/'), {})).text();
const mapScript = html => html.match(/const points\s*=\s*\[[\s\S]*?(?=function chooseHike\s*\()/)[0];

test('ordinary days retain an 08:00 start and every day has a schedule', async () => {
  const html = await page();
  const schedules = [...html.matchAll(/data-schedule-day="(\d+)"/g)];
  assert.equal(schedules.length, 14);
  for (let i=0; i<schedules.length; i++) {
    const day=Number(schedules[i][1]);
    if ([4,5,6,8,9,11,14,17].includes(day)) continue;
    const section=html.slice(schedules[i].index,schedules[i+1]?.index??html.indexOf('id="plans"'));
    for (const [,time] of section.matchAll(/<time datetime="(\d\d:\d\d)">/g)) assert.ok(time>='08:00',day+' starts at '+time);
  }
});

test('both hike choices keep the shared train, safari and coast routes before Maria flies', async () => {
  const html=await page(), context={};
  for(const [,source] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Script(source);
  runInNewContext(mapScript(html),context);
  for(const hike of ['stage13','ella']) {
    for(let day=4;day<=17;day++) assert.ok(context.dailyRoutes(day,hike).length,'Missing route '+day);
    const trainDay=context.dailyRoutes(8,hike,'train');
    assert.equal(trainDay.length,1);
    assert.ok(trainDay[0].ids.includes(22),'Shared Nine Arch Bridge crossing on the 8th');
    assert.deepEqual(Array.from(trainDay[0].ids),[4,23,22,6,30],'Train to Ella then evening car to Yala');
    assert.deepEqual(Array.from(context.dailyRoutes(8,hike,'road')[0].ids),[4,6,30],'Road fallback then car to Yala');
    const yala=context.dailyRoutes(9,hike);
    assert.equal(yala.length,1);
    assert.deepEqual(Array.from(yala[0].ids),[30,10],'Safari at the Yala base, then car to the coast');
    for(const day of [8,9,10,11]) for(const route of context.dailyRoutes(day,hike)) assert.equal(route.color,'#146c61','Together on '+day);
    assert.deepEqual(Array.from(context.dailyRoutes(10,hike)[0].ids),[10,11,10],'Galle Fort day from the coast base');
    assert.deepEqual(Array.from(context.dailyRoutes(11,hike)[0].ids),[10],'Coast day at Unawatuna/Galle');
    assert.ok(context.dailyRoutes(12,hike).some(r=>r.ids[0]===10&&r.ids.at(-1)===13),'Maria coast to CMB');
    assert.ok(context.dailyRoutes(12,hike).some(r=>r.ids[0]===10&&r.ids.at(-1)===27),'Apostolos reaches Sinharaja on the 12th');
    assert.ok(context.dailyRoutes(13,hike).some(r=>r.ids.includes(27)),'Apostolos walks in Sinharaja on the 13th');
    assert.ok(context.dailyRoutes(14,hike).some(r=>r.ids.includes(29)),'Apostolos reaches Matara on the 14th');
    assert.ok(context.dailyRoutes(15,hike).some(r=>r.ids[0]===29&&r.ids.at(-1)===15),'Apostolos reaches Colombo on the 15th');
    assert.ok(context.dailyRoutes(16,hike).some(r=>r.ids[0]===15&&r.ids.at(-1)===13),'Apostolos moves to the airport area on the 16th');
    assert.ok(context.dailyRoutes(5,hike).some(r=>r.ids.includes(14)),'Polonnaruwa on arrival day');
    assert.ok(context.dailyRoutes(10,hike)[0].ids.includes(11),'Keep Galle');
  }
});

test('transport control switches the 8 December train/road tracks and redraws the maps', async () => {
  const html=await page();
  const source=html.match(/function chooseHike\s*\(\)\s*\{[\s\S]*?(?=\n\s*document.querySelector\('#transport-select'\)\.addEventListener)/)[0];
  const tracks=['train','road'].map(mode=>({dataset:{transport:mode},hidden:false}));
  const control={value:'train'};
  const context={document:{querySelector:()=>control,querySelectorAll:q=>q.includes('data-transport')?tracks:[]},drawRoutes(){},dailyMaps:new Map(),drawDailyRoute(){}};
  runInNewContext(source,context);
  for(const mode of ['road','train']) {
    control.value=mode;context.chooseHike();
    for(const track of tracks)assert.equal(track.hidden,track.dataset.transport!==mode);
  }
});

test('daily maps draw the day routes without captions', async () => {
  const html=await page(),rendered=[],control={value:'road'};
  const markers=[];
  const context={document:{querySelector:()=>control},L:{
    polyline(coords){rendered.push(coords);return{addTo(){return this},bindPopup(){return this}}},
    marker(latlng,options){markers.push({latlng,options});return{addTo(){return this},bindPopup(){return this}}},
    divIcon(options){return options}
  }};
  runInNewContext(mapScript(html)+';globalThis.mapPoints=routePoints;',context);
  const view={day:9,layer:{clearLayers(){rendered.length=0}},map:{fitBounds(){}}};
  context.drawDailyRoute(view);
  assert.ok(rendered.some(line=>line.some(p=>p[0]===context.mapPoints[30][2])),'Yala base on the 9th');
  assert.ok(rendered.some(line=>line.some(p=>p[0]===context.mapPoints[10][2])),'Coast base on the 9th');
  view.day=10;context.drawDailyRoute(view);
  assert.ok(rendered.some(line=>line.some(p=>p[0]===context.mapPoints[11][2])),'Galle on the 10th');
  assert.ok(!rendered.some(line=>line.some(p=>p[0]===context.mapPoints[17][2]||p[0]===context.mapPoints[18][2])),'No hike tracks on the 10th');
  assert.ok(markers.length>0,'daily stops render as icon markers');
  assert.ok(markers.every(m=>m.options.icon.html.includes('route-marker-pin')),'each stop pin shows a shape');
  assert.ok(markers.some(m=>m.options.icon.html.includes('i-paw')),'the Yala safari stop uses a paw shape');
  assert.ok(markers.some(m=>m.options.icon.html.includes('i-landmark')),'the Galle stop uses a landmark shape');
  assert.ok(html.includes('map-legend'),'the main map has a legend');
  assert.ok(!html.includes('daily-route-caption'));
});

test('Apostolos return ticket and airport clock times replace the provisional flight', async () => {
  const html = await (await worker.fetch(new Request('https://trip.example/'), {})).text();
  const flights = html.match(/<section[^>]*id="flights"[\s\S]*?<\/section>/)[0].replace(/\s+/g, ' ');
  assert.match(flights, /RETURN · 17–18 DEC/);
  assert.match(flights, /17 Dec · 6E 1170 CMB 20:05 → DEL 23:55/);
  assert.match(flights, /18 Dec · 6E 1901 DEL 07:20 → ATH 11:55/);
  assert.match(flights, /Delhi layover · 7 h 25 min/);
  assert.ok(!html.includes('Expected departure from Sri Lanka on 17 December'));
  assert.ok(html.includes('datetime="14:30"'));
  assert.ok(html.includes('datetime="16:00"'));
  assert.ok(!html.includes('relative to the unconfirmed return flight'));
});

test('removed overview and questionnaire are absent from the page and navigation', async () => {
  const html = await (await worker.fetch(new Request('https://trip.example/'), {})).text();
  for (const removed of ['id="route"', 'href="#route"', 'id="questions"', 'href="#questions"', 'id="questionnaire"', 'loadAnswers', '/api/answers']) {
    assert.ok(!html.includes(removed), 'Still includes ' + removed);
  }
});

test('quick reference links reach the trip sections and the new guides follow the itinerary', async () => {
  const html = await (await worker.fetch(new Request('https://trip.example/'), {})).text();
  const toc = html.match(/<nav[^>]*id="quick-reference"[\s\S]*?<\/nav>/)?.[0];
  assert.ok(toc, 'Missing top table of contents');
  for (const id of ['flights','itinerary','plans','hiking','diving','practical','sources','todo','history','culture','food']) {
    assert.ok(toc.includes('href="#'+id+'"'), 'Missing TOC entry: '+id);
    assert.ok(html.includes('id="'+id+'"'), 'Missing TOC destination: '+id);
  }
  assert.ok(html.indexOf('id="quick-reference"') < html.indexOf('<main>'));
  assert.ok(html.indexOf('id="todo"') > html.indexOf('id="sources"'));
  assert.ok(html.indexOf('id="history"') < html.indexOf('id="culture"'));
  assert.ok(html.indexOf('id="culture"') < html.indexOf('id="food"'));
  assert.match(html, /LKR 100,000 total for both travellers/);
  assert.match(html.replace(/\s+/g, ' '), /Hotels, private drivers, guides, safari and diving are excluded/);
  assert.match(html, /illustration, not a live exchange quote/);
});

test('checklist restores and saves ticks locally, and remains usable if storage fails', async () => {
  const html = await (await worker.fetch(new Request('https://trip.example/'), {})).text();
  const script = html.match(/const todoBoxes\s*=[\s\S]*?\/\/ End trip checklist\./)?.[0];
  assert.ok(script, 'Missing checklist script');
  const setup = (saved, failure) => {
    const boxes = ['todo-cash','todo-driver'].map(id => ({ id, checked:false, addEventListener(type,callback) { this.change=callback; } }));
    const status = {};
    let stored;
    const context = {
      document: { querySelectorAll: () => boxes, querySelector: () => status },
      localStorage: {
        getItem() { if(failure==='read')throw Error('Blocked');return saved; },
        setItem(key,value) { if(failure==='write')throw Error('Full');stored={key,value}; }
      }
    };
    runInNewContext(script, context);
    return {boxes,status,get stored(){return stored;}};
  };
  const state=setup('["todo-cash","unknown"]');
  assert.equal(state.boxes[0].checked,true);
  assert.equal(state.boxes[1].checked,false);
  state.boxes[1].checked=true;
  state.boxes[1].change();
  assert.deepEqual(JSON.parse(state.stored.value),['todo-cash','todo-driver']);
  assert.match(state.status.textContent,/browser only/);
  state.boxes[0].checked=false;
  state.boxes[0].change();
  assert.deepEqual(JSON.parse(state.stored.value),['todo-driver']);
  for(const saved of ['{broken','{}','null'])assert.doesNotThrow(()=>setup(saved));
  const denied=setup(null,'read');
  assert.match(denied.status.textContent,/not be restored/);
  const full=setup(null,'write');full.boxes[0].checked=true;
  assert.doesNotThrow(()=>full.boxes[0].change());
  assert.equal(full.boxes[0].checked,true);
  assert.match(full.status.textContent,/not saved/);
});

test('one shared itinerary has the 8th bridge, the 9th safari-to-coast and no Maria diving', async () => {
  const html=await page();
  for(const removed of ['id="plan-select"','data-plans=','Maria misses','B/C','Maria dives','independent coast','before splitting','one dive day']) assert.ok(!html.includes(removed),'Stale plan: '+removed);
  assert.match(html,/Nine Arch Bridge · together/);
  assert.match(html,/Maria has no diving scheduled/);
  assert.match(html,/Galle Fort, Rumassala and Jungle Beach · Unawatuna\/Galle base/);
  assert.match(html,/booked morning Yala safari, then car to the coast/);
});

test('shared scenic train on the 8th crosses Nine Arch Bridge; the road fallback stays direct', async () => {
  const html=await page(),context={};runInNewContext(mapScript(html),context);
  for(const hike of ['stage13','ella']) {
    const train=context.dailyRoutes(8,hike,'train')[0];
    assert.equal(train.color,'#146c61');
    assert.deepEqual(Array.from(train.ids),[4,23,22,6,30]);
    const road=context.dailyRoutes(8,hike,'road')[0];
    assert.deepEqual(Array.from(road.ids),[4,6,30]);
    assert.ok(!road.ids.includes(23),'Road fallback skips Nanu Oya station');
    assert.deepEqual(Array.from(context.dailyRoutes(9,hike)[0].ids),[30,10],'9th is the safari, then the car to the coast');
    assert.deepEqual(Array.from(context.dailyRoutes(11,hike,'train')[0].ids),[10],'11th is the coast day');
  }
  assert.match(html,/id="transport-select"/);
  assert.match(html,/Nanu Oya → Ella alone ends before Nine Arch Bridge/);
  assert.match(html,/arrival by 14:00/);
});

test('arrival route visits Polonnaruwa before Sigiriya and restores Kandy temple and tea estate', async () => {
  const html=await page(),context={};runInNewContext(mapScript(html),context);
  assert.deepEqual(Array.from(context.dailyRoutes(5,'ella')[0].ids),[0,14,1]);
  const day6=context.dailyRoutes(6,'ella')[0].ids;
  assert.equal(day6[0],1);assert.ok(day6.includes(25));assert.equal(day6.at(-1),3);
  assert.deepEqual(Array.from(context.dailyRoutes(7,'ella')[0].ids),[3,26,4]);
  const card=day=>html.match(new RegExp('<div class="stop" data-date="'+day+'"[\\s\\S]*?(?=<div class="stop" data-date=|<section class="panel" data-thread="plans")'))[0];
  assert.match(card(5),/Polonnaruwa · core-site visit/);
  assert.match(card(5),/Overnight Sigiriya/);
  assert.match(card(5),/14:30/);
  assert.match(card(6),/Temple of the Tooth/);
  assert.match(card(6),/Elephant safari near Sigiriya · 06:30–10:00/);
  assert.match(card(6),/dawn elephant safari/);
  assert.match(card(6),/Overnight Kandy/);
  assert.match(card(7),/Labookellie/);
  assert.match(html,/If arrival or traffic delays/);
});

test('independent trip keeps one-off help where needed without bus references', async () => {
  const html=await page();
  assert.match(html,/Independent trip/);
  assert.ok(!html.includes('id="public-transport"'));
  assert.ok(!html.includes('class="transport-alternatives"'));
  assert.ok(!/SLTB|Bus timetable|bus stand/i.test(html));
  assert.ok(!html.includes('one shared driver for the mountain journey'));
  assert.ok(!html.includes('Keep the driver for luggage'));
  assert.match(html,/one-off driver for 5 December/);
});

test('rainforest replaces final coast day with earlier diving and Galle retained', async () => {
  const html=await page(),context={};runInNewContext(mapScript(html),context);
  assert.deepEqual(Array.from(context.dailyRoutes(13,'ella')[0].ids),[27]);
  assert.deepEqual(Array.from(context.dailyRoutes(14,'ella')[0].ids),[27,28,29]);
  assert.deepEqual(Array.from(context.dailyRoutes(15,'ella')[0].ids),[29,15]);
  assert.deepEqual(Array.from(context.dailyRoutes(16,'ella')[0].ids),[15,13]);
  const card=day=>html.match(new RegExp('<div class="stop" data-date="'+day+'"[\\s\\S]*?(?=<div class="stop" data-date=|<section class="panel" data-thread="plans")'))[0];
  assert.match(card(12),/Maria flies home/);
  assert.ok(!/Dive session/.test(card(12)),'dive session removed from the 12th');
  assert.match(card(12),/cancelled/i);
  assert.match(card(12),/evening transfer to Sinharaja/i);
  assert.ok(!/Free morning at the coast/.test(card(12)));
  assert.match(card(13),/Ultimate Sinharaja Immersion/);
  assert.match(card(13),/full-day guided walk/i);
  assert.match(card(13),/12–14 December/);
  assert.match(card(14),/taxi to Matara/i);
  assert.match(card(14),/coastal-line train/);
  assert.match(card(15),/coastal-line train/);
  assert.match(card(15),/airport area/i);
  assert.match(card(15),/20:05/);
  assert.match(card(16),/Airport-area rest day/);
  assert.match(card(16),/Negombo/);
});

test('first night is the user-confirmed Palitha Homestay booking', async () => {
  const html=await page();
  assert.match(html,/Palitha Homestay/);
  assert.match(html,/Standard Triple Room/);
  assert.match(html,/€19\.28/);
  assert.match(html,/5–6 December 2026/);
  assert.match(html,/Booked · Palitha Homestay/);
});
