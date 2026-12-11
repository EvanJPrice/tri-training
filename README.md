# Triathlon training dashboard

Your own training plan for a full IRONMAN or a 70.3, on your own free website. Workouts go to your Garmin through [intervals.icu](https://intervals.icu); the site shows the plan, your fitness, zones and field tests.

## Set it up (about 10 minutes)

You need free accounts on [GitHub](https://github.com/signup), [Vercel](https://vercel.com/signup) (sign up with GitHub) and [intervals.icu](https://intervals.icu) connected to Garmin Connect, with **Upload planned workouts** turned on in intervals.icu's Garmin settings.

1. Press the button. Pick a password when it asks for `DASHBOARD_PASSWORD`, and add the free Upstash database when it offers one.

   [![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FEvanJPrice%2Ftri-training&project-name=training&repository-name=training&env=DASHBOARD_PASSWORD&envDescription=The+password+you%27ll+sign+in+with&stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22upstash%22%2C%22productSlug%22%3A%22upstash-kv%22%2C%22protocol%22%3A%22storage%22%7D%5D)

2. When it's done, open your new site and sign in with that password.
3. Answer a few questions: your race (name, date, Full or 70.3), your longest triathlon so far, your goal (finish, finish strong, or a time) and your weekly hours (suggested from your answers). Paste your intervals.icu API key (intervals.icu → Settings → Developer Settings).
4. Press **Build my plan**. The next three weeks of workouts appear in intervals.icu and on your watch, and the site keeps them up to date.

On your phone, open the site and **Add to Home Screen** to use it like an app.

## Later

- **Next race:** Settings → Plan → Race → Change. A new plan is built; past workouts stay.
- **Passkey** instead of the password: Settings → Appearance.
- **Claude key** for reading lab reports and meal photos: Settings → Connections.
- **Daily sync** even on days you don't open the site: in Vercel, add a `CRON_SECRET` environment variable (any long random text) and redeploy.

## How the plan works

Joe Friel's periodization: Base, Build, Peak and Race blocks in three-week cycles with a rest week in each (four-week cycles if you've done a 70.3 or a full), field tests in week 1 and about every two months, and a Big Day rehearsal four weekends out. It needs 10 to 52 weeks to race day.
