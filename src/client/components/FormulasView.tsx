const F: Array<{ name: string; formula: string; notes: string }> = [
  { name: 'Training Stress Score (bike, power)', formula: 'TSS = (seconds × NP × IF) ÷ (FTP × 3600) × 100  =  hours × IF² × 100', notes: 'IF (Intensity Factor) = NP ÷ FTP. One hour at FTP = 100 TSS.' },
  { name: 'Run TSS (rTSS)', formula: 'rTSS = hours × IF² × 100,   IF = normalized graded pace ÷ threshold pace (as speeds)', notes: 'Same shape as power TSS, with pace in place of power.' },
  { name: 'Swim TSS (sTSS)', formula: 'sTSS = hours × IF³ × 100,   IF = swim speed ÷ threshold swim speed (CSS)', notes: 'Cubed rather than squared because the power needed to swim faster rises with roughly the cube of speed. Moving time only: rest between repeats is excluded.' },
  { name: 'Planned TSS for heart-rate workouts', formula: 'IF ≈ HR zone mapped to the matching power (bike) or pace (run) zone, edge to edge', notes: "An estimate, the same idea as TrainingPeaks' hrTSS. Example: bike Z2 (81–89% LTHR) ↔ power Z2 (55–74% FTP). Walk breaks count at IF 0.45." },
  { name: 'Completed TSS', formula: 'From intervals.icu: power TSS if you have power, otherwise pace (run, swim) or heart rate', notes: 'intervals.icu calls this "training load". It uses the same TSS scale.' },
  { name: 'Fitness (CTL)', formula: 'CTL today = CTL yesterday + (TSS today − CTL yesterday) ÷ 42', notes: '42-day exponentially weighted average of daily TSS. Rest days count as 0.' },
  { name: 'Fatigue (ATL)', formula: 'ATL today = ATL yesterday + (TSS today − ATL yesterday) ÷ 7', notes: '7-day exponentially weighted average of daily TSS.' },
  { name: 'Form (TSB)', formula: 'TSB today = CTL yesterday − ATL yesterday', notes: "TrainingPeaks uses yesterday's values, so today's workout doesn't change today's form. intervals.icu uses same-day values, so its form number can differ from this one." },
  { name: 'Ramp rate', formula: 'Ramp = CTL today − CTL 7 days ago', notes: 'Fitness gained per week. Above about 8 a week, injury risk rises.' },
  { name: 'Projection', formula: 'Same CTL/ATL/TSB formulas, with planned TSS for future days', notes: 'Race days use an estimate from the pacing plan: swim sTSS + bike TSS (IF 0.70) + run rTSS (IF 0.80).' },
  { name: 'Critical Swim Speed (CSS)', formula: 'CSS per 100 m = (T400 − T200) ÷ 2', notes: 'From a 400 m and a 200 m time trial: 200 m ÷ (T400 − T200) as a speed.' },
  { name: 'Lactate threshold heart rate (LTHR)', formula: 'LTHR = average HR over the last 20 minutes of a 30-minute solo time trial', notes: "Joe Friel's test, for run and bike separately (bike LTHR is usually lower)." },
  { name: 'Bike FTP', formula: 'FTP = average power over a 30-minute solo time trial  (or 95% of a 20-minute test)', notes: "Friel's 30-minute test, or Coggan's 20-minute test." },
  { name: 'Run threshold pace', formula: 'Threshold pace = 30 minutes ÷ distance covered in a 30-minute time trial', notes: 'Average pace over the full 30 minutes, not the last 20.' },
  { name: 'Compliance', formula: 'Done ÷ planned, for time and for distance; the one further off sets the colour: green 80–120%, yellow 50–79% or 121–150%, orange beyond, red missed', notes: 'Planned run distance = planned time × your usual run speed (last 8 weeks); outdoor rides likewise; swims use their planned distance; indoor rides and strength go by time. Weekly compliance % = green and yellow sessions ÷ planned sessions whose day has arrived.' },
  { name: 'Calories burned (Food card)', formula: 'Burned ≈ resting × 1.3 + each workout\'s watch calories − resting × workout seconds ÷ 86,400,   resting = 370 + 21.6 × lean mass (kg)', notes: "Resting burn is Katch–McArdle from your latest DEXA scan; × 1.3 covers everyday movement for a desk job. The watch's workout calories already include resting burn for that time, so it comes off. Workouts without calories (hand logs, Hevy) count as 0. An estimate: ±10–15% is normal." },
  { name: 'Fuel targets (Food card)', formula: 'Protein 1.6–2.0 g/kg.  Carbs by the day\'s swim, bike and run hours: under 30 min 3–5 g/kg, under 1¼ h 5–7, under 3 h 6–10, 3 h or more 8–12', notes: 'Sports nutrition guidance (IOC, ACSM). Hours are what you did, or what is planned today until you have done something. Grams per kg use your latest logged body weight.' },
];

export function FormulasView() {
  return (
    <section className="card">
      <table className="mini formulas">
        <thead><tr><th>Metric</th><th>Formula</th><th>Notes</th></tr></thead>
        <tbody>
          {F.map((f) => (
            <tr key={f.name}><td><b>{f.name}</b></td><td className="formula">{f.formula}</td><td>{f.notes}</td></tr>
          ))}
        </tbody>
      </table>
      <p className="hint">
        Sources: TrainingPeaks help (TSS, IF, Form/TSB), Joe Friel's Quick Guide to Setting Zones (TrainingPeaks), Swim Smooth (CSS). The default 42/7-day time constants are TrainingPeaks' own.
      </p>
    </section>
  );
}
