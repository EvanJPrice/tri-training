import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DEPLOY_URL, TEMPLATE_REPO } from '../shared/template.ts';
import './styles.css';

// /start: the public page an invite opens. What the dashboard is, what you need, and the button that makes your own copy.

const DOES = [
  ['Plans your season', 'Base, Build, Peak and taper for a full or a 70.3, with rest weeks, field tests and a race rehearsal, climbing from the hours you train now.'],
  ['Puts it on your Garmin', 'Structured swims, rides and runs at your own paces, power and heart rate, sent to your watch through intervals.icu.'],
  ['Keeps up with your life', 'Move or skip a workout here or in intervals.icu, add trips and busy weeks, and the plan works around them.'],
  ['Shows how it’s going', 'What you did against the plan, fitness and fatigue over the season, and your test results.'],
];

const NEED = ['A Garmin watch or bike computer', 'A free intervals.icu account linked to Garmin Connect', 'Free GitHub and Vercel accounts (the Deploy button walks you through them)', 'About 10 minutes'];

const STEPS = [
  ['Deploy your own copy', 'Sign in, pick a password for your site, and Vercel builds it.'],
  ['Answer a few questions', 'Your race, your longest triathlon so far, your goal and the hours you have.'],
  ['Connect intervals.icu', 'Paste your API key. Your plan is built and the first weeks land on your Garmin.'],
];

function Start() {
  return (
    <main className="start">
      <section className="start-hero">
        <div className="start-copy">
          <h1>Your own triathlon training plan</h1>
          <p className="start-lead">A plan for a full IRONMAN or a 70.3, built from your race, your experience and your goal. Every workout goes to your Garmin, and the plan adjusts when life moves things around.</p>
          <div className="start-actions">
            <a className="start-button" href={DEPLOY_URL} target="_blank" rel="noreferrer">Deploy your own</a>
            <a className="start-link" href={TEMPLATE_REPO} target="_blank" rel="noreferrer">See the code</a>
          </div>
          <p className="start-note">It’s your own site, with your own data and keys. Free to run.</p>
        </div>
        <img className="start-shot" src="/start/home.png" alt="The dashboard on a phone: this week’s workouts and progress toward race day" width={390} height={844} />
      </section>

      <section className="start-grid">
        {DOES.map(([t, d]) => (
          <div key={t} className="start-item">
            <h2>{t}</h2>
            <p>{d}</p>
          </div>
        ))}
      </section>

      <section className="start-two">
        <div>
          <h2>How it works</h2>
          <ol className="start-steps">
            {STEPS.map(([t, d]) => (
              <li key={t}><strong>{t}</strong><span>{d}</span></li>
            ))}
          </ol>
        </div>
        <div>
          <h2>What you need</h2>
          <ul className="start-need">
            {NEED.map((n) => <li key={n}>{n}</li>)}
          </ul>
          <a className="start-button" href={DEPLOY_URL} target="_blank" rel="noreferrer">Deploy your own</a>
        </div>
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Start />
  </StrictMode>,
);
