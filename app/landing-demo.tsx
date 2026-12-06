"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight, Building2, CalendarDays, Check, FileText, Handshake,
  MapPin, Pause, Play, Search, Send, Settings2, Sparkles, Target, UserRound, Users,
} from "lucide-react";
import styles from "./landing.module.css";

const modes = [
  { title: "Autonomous Mode", description: "AI runs the workflow", icon: Sparkles },
  { title: "Human Approval Mode", description: "AI works, you review", icon: UserRound },
  { title: "Manual Mode", description: "You control each step", icon: Settings2 },
];

const steps = [
  { title: "Discover", icon: Search, messages: ["AI discovers a new prospect.", "Review the prospect AI found.", "Add a prospect to your pipeline."], detail: "Acme Properties matches your real estate outreach profile." },
  { title: "Match & score", icon: Target, messages: ["AI scores the lead against your criteria.", "Review the score and matching criteria.", "Compare the lead to your ideal customer profile."], detail: "Acme Properties scores 96% based on its industry and requirements." },
  { title: "Draft outreach", icon: FileText, messages: ["AI is drafting a personalized email…", "A draft is ready for your review.", "Write a tailored email for this prospect."], detail: "Hi John, I noticed your company is expanding in the real estate sector. We help businesses like yours generate qualified leads." },
  { title: "Send", icon: Send, messages: ["AI sends the email.", "Approve the email before it goes out.", "Send the email when you’re ready."], detail: "Your outreach is recorded on the lead’s activity history." },
  { title: "Follow up", icon: CalendarDays, messages: ["AI schedules a follow-up.", "Review the suggested follow-up date.", "Choose when to follow up with the prospect."], detail: "Follow up in three business days if the prospect hasn’t replied." },
  { title: "Convert", icon: Handshake, messages: ["AI records the booked meeting.", "Confirm the meeting details.", "Book a meeting and update the lead stage."], detail: "The prospect moves to Meeting booked in your pipeline." },
];

export function LandingDemo() {
  const [mode, setMode] = useState(0);
  const [step, setStep] = useState(2);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setPlaying(!preference.matches);
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setStep((current) => (current + 1) % steps.length), 2800);
    return () => window.clearInterval(timer);
  }, [playing]);

  const stage = steps[step];
  const StageIcon = stage.icon;

  return (
    <div className={styles.demoLayout}>
      <div className={styles.modePicker} role="group" aria-label="Automation mode">
        {modes.map(({ title, description, icon: Icon }, index) => (
          <button
            type="button"
            className={styles.mode}
            key={title}
            aria-pressed={index === mode}
            onClick={() => {
              setMode(index);
              setStep(2);
            }}
          >
            <span className={styles.modeIcon}><Icon size={21} aria-hidden="true" /></span>
            <span><strong>{title}</strong><small>{description}</small></span>
          </button>
        ))}
      </div>

      <div className={styles.demoPanel}>
        <div className={styles.demoTop}>
          <span>Example workflow</span>
          <button type="button" className={styles.play} onClick={() => setPlaying((current) => !current)}>
            {playing ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
            {playing ? "Pause" : "Play"}
          </button>
        </div>
        <ol className={styles.demoSteps}>
          {steps.map(({ title, icon: Icon }, index) => (
            <li key={title}>
              <button
                type="button"
                aria-current={index === step ? "step" : undefined}
                onClick={() => {
                  setPlaying(false);
                  setStep(index);
                }}
              >
                <Icon size={23} aria-hidden="true" />
                {title}
                {index < step && <Check size={13} className={styles.stepCheck} aria-hidden="true" />}
              </button>
              {index < steps.length - 1 && <ArrowRight className={styles.stepArrow} size={17} aria-hidden="true" />}
            </li>
          ))}
        </ol>
        <div className={styles.demoDetails}>
          <div className={styles.demoMessage}>
            <StageIcon size={25} aria-hidden="true" />
            <div>
              <h3>{stage.messages[mode]}</h3>
              <p>{stage.detail}</p>
            </div>
          </div>
          <div className={styles.demoLead}>
            <h3>Lead: Acme Properties <span>Score: 96%</span></h3>
            <p><Building2 size={14} aria-hidden="true" /> Real estate</p>
            <p><Users size={14} aria-hidden="true" /> 50–200 employees</p>
            <p><MapPin size={14} aria-hidden="true" /> Delhi, India</p>
          </div>
        </div>
      </div>
    </div>
  );
}
