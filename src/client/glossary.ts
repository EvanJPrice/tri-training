// Plain-language glossary of every term the app, plan and workouts use.
// Each entry: a one-line answer first, then the detail. `live` adds your current number where there is one.

import type { Dashboard } from './api.ts';
import { addDays, daysBetween } from '../shared/dates.ts';
import { BIG_DAY_WEEKS, getWeek, HALF_REHEARSAL, PLAN_WEEKS, PROFILE, RACE_DATE, RACE_DISTANCE, RACE_NAME, RACE_PLACE, TOTAL_WEEKS } from '../shared/plan.ts';
import { BIG_DAY } from '../shared/workouts.ts';

export interface Term {
  id: string;
  term: string;
  /** Abbreviations and other names, also searched. */
  aka?: string[];
  /** Abbreviations spelled out, e.g. ['CTL', 'Chronic Training Load']. Shown on the entry and in the A–Z list. */
  abbr?: Array<[string, string]>;
  short: string;
  body?: string;
  live?: (d: Dashboard) => string | null;
  see?: string[];
  /** Workout block and step names that link here, e.g. 'Warmup'. Not shown. */
  steps?: string[];
}

export interface Group {
  id: string;
  title: string;
  intro?: string;
  terms: Term[];
}

const today = (d: Dashboard) => d.pmc.find((x) => x.date === d.today) ?? null;
const n = (x: number | null | undefined) => (x == null ? null : Math.round(x));

export const GLOSSARY: Group[] = [
  {
    id: 'load',
    title: 'Fitness, fatigue and form',
    intro:
      'The three numbers at the top of Home. They all come from one idea: every workout adds "training stress", and your body responds to it slowly (fitness) and quickly (fatigue). Form is the gap between the two.',
    terms: [
      {
        id: 'tss', abbr: [['TSS', 'Training Stress Score']],
        term: 'Training Stress Score',
        aka: ['TSS', 'training load', 'load'],
        short: 'How hard a workout was, as one number. One hour flat out at your threshold = 100.',
        body:
          'TSS combines how long you went and how hard. An easy hour is about 40–60, an hour at threshold is 100, a long ride can be 200+, and an IRONMAN is roughly 600–800. It lets a swim, a ride and a run be added together. intervals.icu calls it "training load". Walks are left out here: they aren\'t counted as workouts, in weekly totals or in fitness.',
        see: ['if', 'stss', 'hrtss'],
      },
      {
        id: 'fitness', abbr: [['CTL', 'Chronic Training Load']],
        term: 'Fitness',
        aka: ['CTL', 'chronic training load'],
        short: 'How much training your body is used to: your average daily TSS over about the last 6 weeks.',
        body:
          'It rises slowly when you train consistently and falls slowly when you stop. It is not a measure of speed, but more fitness means you can absorb more work. First-time IRONMAN athletes often reach about 80–110 by race day; yours is planned to climb steadily from where your history puts it now.',
        live: (d) => {
          const t = today(d);
          return t ? `Yours today: ${n(t.ctl)}. Projected on race day: ${n(d.raceDay?.ctl) ?? '—'}.` : null;
        },
        see: ['fatigue', 'form', 'ramp'],
      },
      {
        id: 'fatigue', abbr: [['ATL', 'Acute Training Load']],
        term: 'Fatigue',
        aka: ['ATL', 'acute training load'],
        short: 'How tired recent training has made you: your average daily TSS over about the last week.',
        body: 'It jumps up after big days and drops quickly with rest. When fatigue is well above fitness, you are tired; when it is below, you are fresh.',
        live: (d) => {
          const t = today(d);
          return t ? `Yours today: ${n(t.atl)}.` : null;
        },
        see: ['fitness', 'form'],
      },
      {
        id: 'form', abbr: [['TSB', 'Training Stress Balance']],
        term: 'Form',
        aka: ['TSB', 'training stress balance', 'freshness'],
        short: 'Fitness minus fatigue. Negative = tired from training (normal), positive = rested.',
        body:
          'Most of the season your form should be negative: that is training doing its job. Before the race the taper lets fatigue drop while fitness mostly stays, so form turns positive. The plan aims for about +15 to +25 on race morning.',
        live: (d) => {
          const t = today(d);
          return t ? `Yours today: ${t.tsb > 0 ? '+' : ''}${n(t.tsb)}. Race morning (projected): ${d.raceDay ? `${d.raceDay.tsb > 0 ? '+' : ''}${n(d.raceDay.tsb)}` : '—'}.` : null;
        },
        see: ['form-zones', 'taper'],
      },
      {
        id: 'form-zones',
        term: 'Form zones',
        aka: ['fresh', 'neutral', 'optimal training', 'high risk', 'transition zone'],
        short: 'The label under your form number.',
        body:
          'Above +25 "Transition": very rested; fitness is fading if it lasts. +5 to +25 "Fresh": race-ready. −10 to +5 "Neutral": maintaining. −30 to −10 "Optimal training": productive fatigue, where fitness is built. Below −30 "High risk": overreaching; take 2–3 easy days.',
        see: ['form'],
      },
      {
        id: 'ramp',
        term: 'Ramp rate',
        aka: ['ramp'],
        short: 'How fast your fitness is rising: fitness gained in the last 7 days.',
        body: 'About 3–6 a week is a healthy build. Above about 8 a week, injury and illness risk rise, and the app warns you.',
        live: (d) => (d.readiness.ramp != null ? `Yours this week: ${d.readiness.ramp > 0 ? '+' : ''}${d.readiness.ramp}.` : null),
      },
      {
        id: 'pmc', abbr: [['PMC', 'Performance Management Chart']],
        term: 'Performance Management Chart',
        aka: ['PMC', 'fitness chart'],
        short: 'The chart of fitness (blue), fatigue (pink) and form (orange) over time.',
        body: 'Solid lines are what you have done; dashed lines are the projection if you follow the plan, all the way to race day.',
        see: ['projection'],
      },
      {
        id: 'projection',
        term: 'Projection',
        short: 'Where fitness, fatigue and form will be if you do the planned workouts.',
        body: 'It uses each planned workout\'s estimated TSS. Edits you make (moving, shortening, skipping) change the projection straight away.',
      },
      {
        id: 'if', abbr: [['IF', 'Intensity Factor']],
        term: 'Intensity Factor',
        aka: ['IF'],
        short: 'How hard a workout was compared with your threshold. 1.0 = threshold effort.',
        body: 'Easy endurance is about 0.60–0.75, tempo 0.76–0.90, threshold 0.95–1.05. Your IRONMAN pacing plan rides at about 0.70 and runs at about 0.80.',
        see: ['threshold'],
      },
      {
        id: 'np', abbr: [['NP', 'Normalized Power']],
        term: 'Normalized Power',
        aka: ['NP'],
        short: 'Average bike power, adjusted for surges, so a hilly ride counts as hard as it felt.',
        body: 'Only applies if you ride with a power meter.',
      },
      {
        id: 'vi', abbr: [['VI', 'Variability Index']],
        term: 'Variability Index',
        aka: ['VI'],
        short: 'Normalized power ÷ average power: how steady a ride was. 1.00 is perfectly even.',
        body: 'Steady endurance and IRONMAN pacing aim for 1.05 or less. Higher means surges, which cost more than the average power suggests.',
        see: ['np'],
      },
      {
        id: 'decoupling',
        term: 'Aerobic decoupling',
        aka: ['Pa:Hr', 'Pw:Hr', 'cardiac drift'],
        short: 'How far your heart rate drifted up against power (or pace) from the first half of a workout to the second.',
        body: 'Under 5% on a steady ride or run means your aerobic endurance covers that duration. Over 5% means it ran out, or the effort wasn\'t steady, or you were hot, under-fuelled or tired. Only meaningful on a steady workout of an hour or more; intervals and short sessions give noisy numbers.',
        see: ['endurance'],
      },
      {
        id: 'ef', abbr: [['EF', 'Efficiency Factor']],
        term: 'Efficiency Factor',
        aka: ['EF'],
        short: 'Normalized power (or speed) per heartbeat. More output for the same heart rate means fitter.',
        body: 'Compare it between similar easy workouts over weeks; it should creep up during Base.',
        see: ['np', 'decoupling'],
      },
      {
        id: 'stss', abbr: [['sTSS', 'swim Training Stress Score']],
        term: 'Swim TSS',
        aka: ['sTSS'],
        short: 'TSS for swimming, from your pace compared with your CSS.',
        body: 'Swimming faster costs disproportionately more effort, so swim TSS rises with the cube of intensity instead of the square. Rest between repeats does not count.',
        see: ['css'],
      },
      {
        id: 'hrtss', abbr: [['rTSS', 'run Training Stress Score'], ['hrTSS', 'heart-rate Training Stress Score']],
        term: 'Run TSS and heart-rate TSS',
        aka: ['rTSS', 'hrTSS'],
        short: 'TSS for runs (from pace) or for any workout from heart rate when there is no power or pace.',
        body: 'Planned workouts that target heart rate get an estimated TSS from their heart-rate zones; your watch data replaces it with the real number once you have done the workout.',
      },
    ],
  },
  {
    id: 'zones',
    title: 'Thresholds, tests and zones',
    intro: 'Your workouts are set as percentages of a few personal numbers. The field tests in weeks 1, 9, 21 and 31 measure them.',
    terms: [
      {
        id: 'threshold', abbr: [['LT', 'lactate threshold']],
        term: 'Threshold',
        aka: ['lactate threshold', 'LT'],
        short: 'The hardest effort you can hold for about an hour. Everything is measured against it.',
        body: 'Above it, fatigue builds fast; below it, you can keep going for a long time. IRONMAN racing is well below threshold.',
      },
      {
        id: 'lthr', abbr: [['LTHR', 'Lactate Threshold Heart Rate']],
        term: 'Lactate threshold heart rate',
        aka: ['LTHR'],
        short: 'Your heart rate at threshold. Heart-rate zones are percentages of it.',
        body: 'Measured with a 30-minute solo time trial: your average heart rate over the last 20 minutes. It is different for running and cycling (cycling is usually 5–10 bpm lower), so you test both.',
        see: ['field-test'],
      },
      {
        id: 'ftp', abbr: [['FTP', 'Functional Threshold Power']],
        term: 'Functional Threshold Power',
        aka: ['FTP'],
        short: 'The bike power, in watts, you can hold for about an hour.',
        body: 'Only matters if you ride with a power meter or smart trainer. Without one, bike workouts use heart rate instead (the default).',
        see: ['power-meter'],
      },
      {
        id: 'threshold-pace',
        term: 'Run threshold pace',
        short: 'The running pace you can hold for about an hour, per km.',
        body: 'From the 30-minute run test: 30 minutes divided by the distance you covered.',
      },
      {
        id: 'css', abbr: [['CSS', 'Critical Swim Speed']],
        term: 'Critical Swim Speed',
        aka: ['CSS'],
        short: 'Your swim threshold pace per 100 m. Swim workouts are set from it.',
        body: 'From a 400 m and a 200 m time trial: CSS = (400 m time − 200 m time) ÷ 2. Example: 8:00 and 3:50 give 2:05 per 100 m. Endurance swims are a few seconds per 100 m slower than CSS; CSS sets are right on it. In a CSS set, swim every 100 at the same pace with short rests: the first few feel controlled, the last few hard. Watch the pace clock so you don\'t go out too fast.',
      },
      {
        id: 'field-test', abbr: [['TT', 'time trial']],
        term: 'Field tests',
        aka: ['time trial', 'TT', 'test week'],
        steps: ['Test', 'Time trial first 10 min', 'Time trial last 20 min'],
        short: 'Short all-out efforts that set your zones: swim CSS test, 30-minute bike test, 30-minute run test.',
        body: 'Done in weeks 1, 9, 21 and 31, one per day, 48 hours apart, so each is done fresh. Log the results under Zones & tests and every upcoming workout updates to your new numbers. Pacing: start at an effort you are sure you can hold and only push harder near the end; starting too hard is the usual mistake.',
      },
      {
        id: 'ftp-20',
        term: '20-minute FTP test',
        short: 'An alternative bike test with a power meter: FTP = 95% of your 20-minute average power.',
      },
      {
        id: 'zones-list', abbr: [['Z1–Z5', 'Zone 1 to Zone 5']],
        term: 'Training zones',
        aka: ['Z1', 'Z2', 'Z3', 'Z4', 'Z5', 'Z5a', 'Z5b', 'Z5c', 'zone'],
        short: 'Effort levels from 1 (very easy) to 5 (very hard), set from your threshold.',
        body:
          'Z1 Recovery: very easy, conversational. Z2 Aerobic/Endurance: steady, still able to talk in sentences; most of your training and your IRONMAN effort. Z3 Tempo: comfortably hard, a few words at a time. Z4 Sub-threshold: hard, just below threshold. Z5a–c: at and above threshold, short efforts only. Joe Friel\'s zones are used throughout.',
      },
      { id: 'max-hr', abbr: [['HR', 'heart rate'], ['bpm', 'beats per minute']], term: 'Maximum heart rate', aka: ['max HR'], short: 'The highest your heart rate goes.', body: 'Zones here use threshold, not max HR, because threshold is more reliable to measure and more relevant to endurance racing.' },
      {
        id: 'rhr', abbr: [['RHR', 'resting heart rate']],
        term: 'Resting heart rate',
        aka: ['RHR'],
        short: 'Your heart rate at rest, measured by your watch overnight.',
        body: 'A rise of 5+ bpm above your normal for 2 days in a row often means fatigue or illness is coming on; the app warns you.',
      },
      { id: 'hrv', abbr: [['HRV', 'heart rate variability']], term: 'Heart rate variability', aka: ['HRV'], short: 'Variation between heartbeats; a recovery marker on some watches.', body: 'If your watch records it, it is another recovery marker; resting heart rate is the one the app checks.' },
      { id: 'vo2max', abbr: [['VO2 max', 'maximal oxygen uptake: the most oxygen your body can use per minute']], term: 'VO2 max', short: "Your watch's estimate of your aerobic engine.", body: 'Useful as a trend; the plan does not use it to set workouts.' },
      { id: 'power-meter', term: 'Power meter and smart trainer', short: 'Devices that measure your bike effort in watts.', body: 'With one, bike workouts are set in watts (% of FTP), with heart rate as a check. Settings → Zones & tests → Bike workout targets switches them to heart rate.' },
      { id: 'cadence', abbr: [['rpm', 'revolutions per minute'], ['spm', 'steps per minute']], term: 'Cadence', aka: ['rpm', 'spm'], short: 'Pedal revolutions per minute (bike) or steps per minute (run).', body: 'The plan asks for 85–95 rpm on the bike: lighter gears, faster legs, less muscle fatigue for the run. Running, aim for about 170–180 steps a minute on easy runs: shorter, quicker steps land under your body and ease the load on your knees.' },
      { id: 'knee', term: 'Knee pain rules', aka: ['patellar tendon', 'tendinopathy', 'pain scale', 'wall sit', 'Spanish squat'], short: 'Up to 3/10 knee pain while running is OK if it settles within 24 hours.', body: 'Check the next morning with stairs or a single-leg squat. Worse than the day before: shorten your next run or ride instead. Before every run, 5 × 30–45 s wall sit or Spanish squat calms the tendon and loads it. From Base 1, legs sessions start with hops (pogo hops → skips → bounds → single-leg hops), one step at a time: move up only after a session leaves no reaction the next morning.' },
    ],
  },
  {
    id: 'season',
    title: 'The season plan',
    intro: 'The 39 weeks follow Joe Friel\'s periodization: general fitness first, then race-specific work, then rest before the race.',
    terms: [
      { id: 'periodization', term: 'Periodization', short: 'Training in phases, each with a job, instead of the same week over and over.' },
      { id: 'atp', abbr: [['ATP', 'Annual Training Plan']], term: 'Annual Training Plan', aka: ['ATP', 'season'], short: 'The whole season at a glance: the Season tab.' },
      { id: 'prep', term: 'Prep', short: 'Weeks 1–6: build the habit, learn technique, set your baselines. Gentle volume.' },
      { id: 'base', term: 'Base 1, 2 and 3', aka: ['base'], short: 'Build your aerobic engine: lots of steady Zone 2, then some tempo and hills, then the longest steady sessions.' },
      { id: 'build', term: 'Build 1 and 2', aka: ['build'], short: 'Make it race-specific: long rides and runs at race effort, muscular endurance, open water, a brick.' },
      { id: 'peak', term: 'Peak', short: 'Two weeks before race week: volume comes down, a little intensity stays, fatigue starts to clear.' },
      { id: 'taper', term: 'Taper and race week', aka: ['race week'], short: 'Cutting training before the race so you arrive rested but still fit.', body: 'Volume drops a lot; short, sharp sessions keep you sharp. Form should rise to about +15 to +25 by race morning.' },
      { id: 'transition-phase', term: 'Transition (phase)', short: 'An easy, unstructured week after the half-distance rehearsal to recover before the second build.', see: ['t1t2'] },
      { id: 'rest-week', term: 'Rest week', aka: ['recovery week'], short: 'Every third week, volume drops by about half so your body absorbs the training.', body: 'Fitness is built during recovery, not during the hard work itself. Field tests sit in rest weeks so you test fresh.' },
      { id: 'block', term: 'Training block', short: 'Two harder weeks followed by a rest week (Friel\'s advice for first-timers).' },
      { id: 'big-day', term: 'Big Day', short: 'A race rehearsal: about 1 h swim, 5 h ride, 2 h run at race effort, with breaks between.', body: 'One, on Jul 17, four weeks before the race, to practise pacing, fueling and kit. It is a big effort, so the following week is a rest week. (The half-distance rehearsal in May is the other one.)' },
      { id: 'half-rehearsal', term: 'Half-distance rehearsal', short: 'A solo 1.2 mi swim, 56 mi ride, 13.1 mi run on May 23. No race entry needed.', body: 'Checks pacing and fueling twelve weeks before the race, then the second build starts.' },
      { id: 'a-race', term: 'A race', short: 'Your main goal race.' },
    ],
  },
  {
    id: 'workouts',
    title: 'Workouts',
    terms: [
      { id: 'warmup', term: 'Warmup and cooldown', steps: ['Warmup', 'Cooldown'], short: 'Easy minutes at the start and end of every workout.', body: 'Short on time? Shorten the main set, not the warmup.' },
      { id: 'endurance', term: 'Endurance', aka: ['aerobic', 'steady', 'Zone 2'], steps: ['Endurance', 'Steady'], short: 'Steady, comfortable effort you could hold for hours. The backbone of IRONMAN training.', body: 'You can talk in full sentences. Bike: shift down and spin up hills instead of surging. If your heart rate drifts up late in a long session, ease off to stay in the zone.' },
      { id: 'recovery', term: 'Recovery', steps: ['Easy', 'Easy 5 km'], short: 'Very easy (Zone 1). Helps you recover; it should feel almost too easy.' },
      { id: 'tempo', term: 'Tempo', steps: ['Tempo'], short: 'Comfortably hard (Zone 3), in blocks of 15–20 minutes.', body: 'A few words at a time. On the bike, seated at 85–95 rpm. Heart rate lags a few minutes behind, so start each block by feel rather than chasing the number.' },
      { id: 'me', abbr: [['ME', 'muscular endurance']], term: 'Muscular endurance', aka: ['ME'], short: 'Long intervals in Zone 3–4 that teach your legs to hold pace late in a race.', body: 'Stay seated, push a slightly bigger gear at a steady cadence, and hold the same effort from the first minute to the last. Spin easily between them. If the last one is much harder than the first, start the next session a little easier.' },
      { id: 'intervals', term: 'Intervals and repeats', aka: ['reps', 'sets', '4×100'], short: 'Hard efforts with rest between. "6×100 m" means six 100 m swims.', body: 'In the workout text, "6x" before a block means repeat it 6 times.' },
      { id: 'rest-interval', abbr: [['RI', 'rest interval']], term: 'Rest interval', aka: ['RI', 'Rest 15s'], steps: ['Rest', 'Rest fully'], short: 'The pause between repeats, e.g. 15 seconds at the wall in the pool.', body: 'Between repeats: stop at the wall and watch the pace clock so you leave on time. "Rest fully" (in the CSS test, between the 400 and the 200): about 5 minutes hanging at the wall or swimming very slowly, until your breathing is back to normal and you feel ready to go all-out again.' },
      { id: 'strides', term: 'Strides', steps: ['Stride'], short: 'Relaxed 20-second accelerations to fast (not sprinting), with a walk between. Good for running form.', body: 'Build smoothly to about your 5 km race pace over the 20 seconds, then ease off. Tall and relaxed, quick light steps. Walk until fully recovered before the next one.' },
      { id: 'hills', term: 'Hills', aka: ['hill repeats'], steps: ['Hilly route'], short: 'A run on a rolling or hilly route: steady and moderately hard up, easy down. Builds strength with less pounding than speedwork.', body: 'Uphill: shorter stride, quick cadence, stand tall with a slight lean from the ankles, and drive your arms. Hold the effort, not the pace; slowing down is fine. Downhill: relaxed, quick steps landing under you, not braking on your heels. Go gently on long, steep descents for your knee.' },
      { id: 'run-walk', term: 'Run-walk', aka: ['9:1'], short: 'Run 9 minutes, walk 1, from the start. Used on long runs and in the race.', body: 'Friel\'s method for novices: it keeps long runs from wrecking your legs and is often faster over a marathon after a 112-mile ride. Walk briskly for the full minute, even when you feel fresh, from the very first one; your watch beeps when to switch. Use the walks to eat and drink.' },
      { id: 'long-run', term: 'Long run', short: 'The week\'s longest run, on Saturday, capped at 2.5 hours.' },
      { id: 'long-ride', term: 'Long ride', short: 'The week\'s longest ride, on Sunday, building to about 5 hours.', body: 'You ride three times a week: this long ride, a harder ride on Tuesday and an easy ride on Thursday. Together they are about half your training time, because the bike is about half of race day.' },
      { id: 'brick', term: 'Brick', steps: ['Off the bike'], short: 'A run straight after a ride, to get used to running on tired legs.', body: 'The plan uses short 15-minute bricks at goal effort. Change shoes quickly. Your legs will feel heavy and strange at first: take short, quick steps and go by heart rate, not pace; it settles after 5–10 minutes.' },
      { id: 'cadence-drills', term: 'Cadence drills', steps: ['Cadence drills'], short: 'One-minute spells of fast pedaling (100–110 rpm) at an easy effort, to smooth out your pedal stroke.', body: 'Shift to a lighter gear and spin faster without pushing harder: your effort stays in Zone 2. Keep your hips still on the saddle and your upper body quiet; if you start bouncing, back off a few rpm until it smooths out. Think of pulling your foot back across the bottom of the stroke, like scraping mud off your shoe.' },
      { id: 'openers', term: 'Openers', steps: ['Openers'], short: 'A few 1-minute efforts at threshold to wake your legs up before a test.', body: 'Ride each at about the effort you will hold in the test, then spin easily. Brisk, not exhausting.' },
      { id: 'swim-drills', term: 'Swim drills', steps: ['Drills'], short: 'Exercises that fix one part of your stroke at a time.', body: 'Swim them easy: the point is the feel, not the pace. On each 50, drill the first length and swim the second normally, keeping the feel. Fins help if you stall or sink.', see: ['catch-up', 'six-kick-switch', 'fingertip-drag'] },
      { id: 'catch-up', term: 'Catch-up', short: 'Freestyle where one hand waits out in front until the other arrives.', body: 'Push off with both arms stretched ahead. Pull with one arm while the other stays put; when the pulling hand comes back and touches the waiting one, that one pulls. Teaches a long body and a full reach. Keep kicking steadily so your legs don\'t sink while you wait, and breathe to the side of the pulling arm.' },
      { id: 'six-kick-switch', term: 'Six-kick switch', aka: ['6-kick switch'], short: 'Six kicks on your side, one stroke to roll to the other side, repeat.', body: 'Lie on your side: bottom arm stretched ahead, top arm along your hip, face down looking at the pool floor. Kick six times, take one stroke to roll onto your other side, and kick six again. Turn your head to breathe while on your side, then look down again before you switch. Teaches rotating from the hips, not just the shoulders. Fins make it much easier while you learn it.' },
      { id: 'fingertip-drag', term: 'Fingertip drag', short: 'Freestyle with your fingertips trailing along the water as your arm comes forward.', body: 'As your arm leaves the water at your hip, lift the elbow high and let your fingertips drag along the surface all the way to the front, then slide the hand in. Teaches a relaxed, high-elbow recovery with the hand close to your body. Keep the shoulder loose; if your arm swings out wide or straight, slow down.' },
      { id: 'build-set', term: 'Build set', steps: ['Build'], short: 'Short swims that get faster, to wake up your stroke before the main set.', body: 'Start each 50 easy and pick up the pace through the length, finishing quick. Keep the stroke long as you speed up: faster arms, not shorter strokes.' },
      { id: 'stroke-count', term: 'Stroke count', short: 'Strokes per pool length. Fewer at the same effort means a more efficient stroke.', body: 'Count every hand entry on one length. Check it on the first and last reps of a set: if it climbs, your stroke is shortening as you tire.' },
      { id: 'pull', term: 'Pull and pull buoy', steps: ['Pull'], short: 'Swimming with a float between your legs so only your arms work.', body: 'Squeeze the buoy between your thighs and let your legs trail. Focus on catching the water early with a high elbow and pushing it back past your hip. No buoy? Swim it normally.' },
      { id: 'ladder', term: 'Ladder', short: 'A set whose distances go up (and sometimes back down), e.g. 100-200-300-200-100.', body: 'Swim every rep at the same steady pace, short and long alike; the long one in the middle is where pacing counts.' },
      { id: 'open-water', abbr: [['OW', 'open water']], term: 'Open water', aka: ['OW'], steps: ['Continuous'], short: 'Swimming in a lake or the sea, May–October. Practise sighting and swimming in a wetsuit.', body: 'Sighting: every 6–8 strokes, lift just your eyes above the water as you start a breath, spot a landmark, then turn your head to breathe. Start easy and never swim alone. In the pool, swim the distance without stopping, at race effort.' },
      { id: 'swim-class', term: 'Swim class', steps: ['50s', '50s again', 'Round 1', 'Round 2', 'Strokes + bodyweight', 'Bodyweight exercise'], short: 'Your Tuesday evening class. The plan\'s version is a guide; follow the coach.', body: 'Rounds of 50s: three steady, two faster, one fast, so each round gets quicker as the reps drop. Then 50 of each stroke with an exercise on the deck between, such as push-ups, squats or a plank. Then two sets of 6 × 50.' },
      { id: 'race-effort', term: 'Race effort and goal pace', steps: ['Race effort'], short: 'The effort you plan to hold on race day: Zone 2 on the bike, steady Zone 2 running with walk breaks.', body: 'How it feels: steady and controlled, as if you could keep going for hours. Bike: hold back; your run depends on it. Run: the walk breaks still apply. Eat and drink exactly as you will on race day.' },
      { id: 'structured', term: 'Structured workout', short: 'A workout with steps and targets your watch guides you through, beeping when to change.' },
      { id: 'rpe', abbr: [['RPE', 'rate of perceived exertion']], term: 'Rate of perceived exertion', aka: ['RPE', 'how hard it felt'], short: 'How hard a workout felt to you, on a scale from very easy to all-out.', body: 'You pick it when you log a workout your watch did not record; the app uses it to estimate the workout\'s TSS.' },
      { id: 'easy-version', term: 'Easy version', short: 'In the app, swaps a hard session for an easy one of the same length. Use it when tired or sick.' },
    ],
  },
  {
    id: 'strength',
    title: 'Strength',
    intro: 'Strength phases follow Friel, going heavy from the start because you already lift: heavy in Prep and Base 1–2, heavy maintenance from Base 3, lighter in Peak, stopping 10 days before the race. Legs (Mon, Thu) and upper body (Wed, Fri) are separate sessions, so heavy legs and bench never share a day.',
    terms: [
      { id: 'aa', abbr: [['AA', 'anatomical adaptation']], term: 'Anatomical adaptation', aka: ['AA'], short: "Friel's first phase: light weights, 20–30 reps, to prepare muscles and tendons. Skipped in your plan because you've been lifting for a year." },
      { id: 'mt', abbr: [['MT', 'max transition']], term: 'Max transition', aka: ['MT'], short: "Friel's bridge from light to heavy weights (3 × 8–10). Skipped in your plan: you go straight to heavy." },
      { id: 'ms', abbr: [['MS', 'max strength']], term: 'Max strength', aka: ['MS'], short: 'Prep and Base 1–2: heavy main lifts, 4 × 4–6. Legs twice a week (Mon, Thu), upper body twice (Wed, Fri). Builds force for climbing and running late.' },
      { id: 'sm', abbr: [['SM', 'strength maintenance']], term: 'Strength maintenance', aka: ['SM'], short: 'From Base 3: main lifts still heavy (3 × 5–6), fewer sets. Legs twice a week in Base 3 and once in Build; upper body twice. Peak weeks are lighter, 2 sets. Keeps the strength you built without adding fatigue.' },
      { id: 'sets-reps', term: 'Sets × reps', short: '"3 × 12" means 3 rounds of 12 repetitions, resting between rounds.' },
      { id: 'rir', abbr: [['RIR', 'reps in reserve']], term: 'Reps in reserve', aka: ['left in the tank', 'RIR'], short: 'How many more reps you could have done. "2–3 left in the tank" means stop well before you can\'t do another.' },
      { id: 'failure', term: 'To failure', short: 'Lifting until you can\'t do another rep. This plan never does: it adds fatigue without helping endurance.' },
      { id: 'session-ab', term: 'Legs A, legs B and upper body', aka: ['Session A and B'], steps: ['Lifts'], short: 'Legs A: leg press or squat, Romanian deadlift, calf raises, plank. Legs B: Bulgarian split squat, hip thrust, single-leg extensions, side plank, dead bug. Upper body: bench press, close-grip pulldown, row, face pulls. When legs come once a week, A and B alternate by week.' },
      { id: 'e1rm', abbr: [['e1RM', 'estimated one-rep max'], ['1RM', 'one-rep max']], term: 'Estimated max', aka: ['e1RM', '1RM'], short: 'The most you could lift once, estimated from a set (weight × (1 + reps ÷ 30)). Suggested weights work back from it to the session\'s reps, leaving 2 in the tank.' },
      { id: 'hops', term: 'Hops', aka: ['plyometrics', 'pogo hops', 'A-skips', 'bounds'], steps: ['Hops', 'Your current hop step (see notes)'], short: 'Quick, springy jumps that toughen your patellar tendon. One step of the progression at a time.', body: 'Pogo hops: small, fast hops on both feet, knees nearly straight, springing off the balls of your feet. Skipping and A-skips: skip with a high knee, landing under your hips. Two-leg bounds: long jumps forward from both feet, landing softly and sticking it. Single-leg hops: on one leg, left first, soft landings with the knee over your toes. Land quietly every time; noisy landings mean you are tired. Move up a step only when a session leaves no knee reaction the next morning.', see: ['knee'] },
      { id: 'leg-extension', term: 'Single-leg extension', steps: ['Single-leg extension, 3 s pause at the top'], short: 'Straightening one knee against the machine pad, for your patellar tendon.', body: 'One leg at a time, left first. Straighten the knee fully, hold 3 seconds at the top, and lower slowly. Moderate weight: it should load the tendon without sharp pain.', see: ['knee'] },
    ],
  },
  {
    id: 'race',
    title: 'Race day',
    terms: [
      { id: 'distances', term: 'IRONMAN distances', short: '2.4 mi (3.8 km) swim, 112 mi (180 km) bike, 26.2 mi (42.2 km) run.' },
      { id: 't1t2', abbr: [['T1', 'transition 1 (swim to bike)'], ['T2', 'transition 2 (bike to run)']], term: 'T1 and T2', aka: ['transition'], short: 'The changeovers: T1 is swim to bike, T2 is bike to run. Your time in them counts.' },
      { id: 'cutoffs', term: 'Cutoff times', short: 'Time limits on course. Typically 2:20 for the swim, about 10:30 for swim plus bike, 17:00 to finish.', body: 'Each race sets its own: check its athlete guide.' },
      { id: 'aid-station', term: 'Aid station', short: 'Food and drink points on the bike and run courses. The plan: walk through every run aid station.' },
      { id: 'fueling', term: 'Fueling', short: 'Eating and drinking while racing: about 60–90 g carbohydrate and 500–750 ml fluid per hour.', body: 'Practise it on every long ride and run; your gut needs training too.' },
      { id: 'pacing', term: 'Pacing', short: 'Holding back early so you can keep going late. Most first-timers ride too hard and walk the marathon.' },
      { id: 'dnf', abbr: [['DNF', 'did not finish']], term: 'DNF', short: 'Did not finish.' },
    ],
  },
  {
    id: 'app',
    title: 'The app and syncing',
    terms: [
      { id: 'compliance', term: 'Compliance', aka: ['green', 'yellow', 'orange', 'red'], short: 'How closely you did what was planned, by time and distance.', body: 'Time and distance are each compared with the plan, and the one further off sets the colour: green 80–120%, yellow 50–79% or 121–150%, orange beyond that, red missed, grey done but not planned. Runs are planned by time, so their distance is estimated from your usual pace; a 5 km run against a 2-hour long run is about 25%. If the watch caught only part of a workout, Mark done turns it green and counts it in full, keeping the recording as it is.' },
      { id: 'planned-completed', term: 'Planned vs completed', short: 'What the plan asked for, next to what your watch recorded.' },
      { id: 'readiness', term: 'Readiness checks', aka: ['warning flags'], short: 'Daily checks for warning signs: deep fatigue, ramping too fast, resting heart rate up, short sleep.' },
      { id: 'intervals-icu', term: 'intervals.icu', short: 'The free service that sits between your Garmin and this app.', body: 'It sends planned workouts to your watch and receives your finished activities and health data.' },
      { id: 'garmin-connect', term: 'Garmin Connect', short: 'Garmin\'s app. Your watch syncs through it; workouts appear under Training → Training Calendar.' },
      { id: 'sync', term: 'Sync and auto-sync', short: 'Every morning the next 3 weeks of workouts are sent to intervals.icu, and from there to your watch.', body: 'Edits and new test results go out immediately. Moves and deletions you make in intervals.icu come back into the app.' },
      { id: 'calendar-feed', abbr: [['ICS', 'iCalendar, the file format calendar apps read']], term: 'Calendar feed', aka: ['ICS', 'Google Calendar'], short: 'The link that shows your workouts in Google Calendar, at their planned times.', body: 'Google refreshes it every few hours. It is read-only: change workouts in the app.' },
      { id: 'edits', term: 'Your changes', aka: ['edit', 'move', 'skip', 'remove', 'reset to plan'], short: 'Workouts you moved, retimed, resized, made easy, annotated or removed. Listed in Settings → Plan with an undo; a removed workout stays faded on the calendar so you can restore it.' },
      { id: 'passkey', term: 'Passkey', short: 'How you sign in: Face ID or Touch ID instead of a password. Stored in iCloud Keychain.' },
      { id: 'demo', term: 'Demo mode', short: 'Sample data shown when the app has no intervals.icu connection.' },
    ],
  },
];

const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const hrs = (mins: number) => (mins < 60 ? `${mins} min` : `${mins / 60} h`);

/**
 * The glossary for the current plan. The season entries follow the plan (its weeks, Big Day, race); the
 * knee entries only for a profile with a knee to look after, and the athlete's own numbers (heart rate, bikes,
 * cadence) from the profile's glossary text.
 */
export function glossary(): Group[] {
  const knee = PROFILE.extras?.knee;
  const prepWeeks = PLAN_WEEKS.findIndex((w) => w.phase !== 'Prep');
  const bigDays = [...BIG_DAY_WEEKS].map((w) => addDays(getWeek(w).start, 5));
  const bd = BIG_DAY[RACE_DISTANCE];
  const patch: Record<string, Partial<Term> | null> = {
    prep: prepWeeks ? { short: `${prepWeeks === 1 ? 'Week 1' : `Weeks 1–${prepWeeks}`}: build the habit, learn technique, set your baselines. Gentle volume.` } : null,
    'transition-phase': HALF_REHEARSAL ? {} : null,
    'half-rehearsal': HALF_REHEARSAL ? { short: `A solo 1.2 mi swim, 56 mi ride, 13.1 mi run on ${day(HALF_REHEARSAL.date)}. No race entry needed.` } : null,
    'big-day': bigDays.length
      ? {
          short: `A race rehearsal: about ${hrs(bd.swim)} swim, ${hrs(bd.bike)} ride, ${hrs(bd.run)} run at race effort, with breaks between.`,
          body: `One, on ${day(bigDays[0]!)}, ${Math.round(daysBetween(bigDays[0]!, RACE_DATE) / 7)} weeks before the race, to practise pacing, fueling and kit. It is a big effort, so the following week is a rest week.${HALF_REHEARSAL ? ` (The half-distance rehearsal in ${new Date(`${HALF_REHEARSAL.date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })} is the other one.)` : ''}`,
        }
      : null,
    'a-race': { short: `Your main goal race: ${RACE_NAME}${RACE_PLACE ? ` in ${RACE_PLACE.split(',')[0]}` : ''} on ${day(RACE_DATE)}, ${RACE_DATE.slice(0, 4)}.` },
    cutoffs: PROFILE.race.distance === 'half' ? { short: 'Time limits on course. Typically 1:10 for the swim, 5:30 for swim plus bike, 8:30 to finish.' } : {},
    knee: knee ? {} : null,
    hops: knee ? { body: entry('hops').body!.replace('left first', `${knee.side} first`) } : null,
    'leg-extension': knee
      ? { body: entry('leg-extension').body!.replace('left first', `${knee.side} first`) }
      : { short: 'Straightening one knee against the machine pad, for the patellar tendons.', body: 'One leg at a time. Straighten the knee fully, hold 3 seconds at the top, and lower slowly. Moderate weight: it should load the tendon without sharp pain.', see: [] },
    hills: knee ? {} : { body: entry('hills').body!.replace(' Go gently on long, steep descents for your knee.', '') },
    // The athlete's own numbers and kit.
    ...PROFILE.extras?.glossary,
  };
  const groups = GLOSSARY.map((g) => ({
    ...g,
    intro: g.id === 'season' ? `The ${TOTAL_WEEKS} weeks follow Joe Friel's periodization: general fitness first, then race-specific work, then rest before the race.` : g.intro,
    terms: g.terms.flatMap((t) => (patch[t.id] === null ? [] : [{ ...t, ...patch[t.id] }])),
  }));
  const ids = new Set(groups.flatMap((g) => g.terms.map((t) => t.id)));
  return groups.map((g) => ({ ...g, terms: g.terms.map((t) => (t.see ? { ...t, see: t.see.filter((id) => ids.has(id)) } : t)) }));
}

function entry(id: string): Term {
  return GLOSSARY.flatMap((g) => g.terms).find((t) => t.id === id)!;
}

export const ALL_TERMS = GLOSSARY.flatMap((g) => g.terms.map((t) => ({ ...t, group: g.id })));

/** Every abbreviation, spelled out, A–Z. */
export const ABBREVIATIONS = ALL_TERMS.flatMap((t) => (t.abbr ?? []).map(([short, long]) => ({ short, long, id: t.id }))).sort((a, b) => a.short.localeCompare(b.short, 'en', { sensitivity: 'base' }));

// Workout block titles and step cues → glossary entries. Named steps win over terms and other names,
// so 'Build' (a swim set) isn't Build (the phase). "Round 1 · fast" matches "Round 1".
const STEP_TERMS = new Map<string, string>([
  ...ALL_TERMS.flatMap((t) => [t.term, ...(t.aka ?? [])].map((k) => [k.toLowerCase(), t.id] as const)),
  ...ALL_TERMS.flatMap((t) => (t.steps ?? []).map((k) => [k.toLowerCase(), t.id] as const)),
]);

/** The glossary entry a workout block or step name links to, if any. */
export function termForStep(name: string): string | undefined {
  return STEP_TERMS.get(name.split(' · ')[0]!.trim().toLowerCase());
}
