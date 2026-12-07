import { useEffect, useState } from "react";
import { Link } from "react-router";
import { serviceImages } from "../config/discovery";
import { services } from "../config/services";

import { useLabel, useText } from "./Language";
const slides = services.filter((s) => serviceImages[s.slug]);
export function CinematicHero() {
  const t = useText();
  const label = useLabel();
  const [slide, setSlide] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number | undefined;
    function sync() {
      window.clearInterval(timer);
      if (!motion.matches && document.visibilityState === "visible")
        timer = window.setInterval(
          () => setSlide((n) => (n + 1) % slides.length),
          4000,
        );
    }
    sync();
    motion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearInterval(timer);
      motion.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [paused]);
  const current = slides[slide];
  return (
    <section
      className="hero cinematic"
      aria-label={label("Recruitment and travel")}
      onFocusCapture={(event) => {
        if (
          !event.currentTarget.contains(event.relatedTarget) &&
          event.target.matches(":focus-visible")
        )
          setPaused(true);
      }}
    >
      <picture>
        <img
          key={current.slug}
          fetchPriority="high"
          src={"/images/" + serviceImages[current.slug] + ".webp"}
          alt=""
        />
      </picture>
      <div className="wrap heroText">
        <p className="eyebrow">
          <i />
          {t(
            "International recruitment & travel",
            "আন্তর্জাতিক নিয়োগ ও ভ্রমণ",
            "التوظيف الدولي والسفر",
          )}
        </p>
        <h1>
          {t("Your skills.", "আপনার দক্ষতা।", "مهاراتك.")}
          <br />
          <em>{t("Global opportunities.", "বিশ্বজুড়ে সম্ভাবনা!", "فرص حول العالم.")}</em>
        </h1>
        <p className="intro">
          {t(
            "Explore overseas work, plan your journey and follow your application.",
            "বিদেশে কাজ খুঁজুন, ভ্রমণের পরিকল্পনা করুন ও আবেদনের অগ্রগতি দেখুন।",
            "اكتشف فرص العمل في الخارج وخطط لرحلتك وتابع طلبك.",
          )}
        </p>
        <div className="actions">
          <Link className="button" to="/apply">
            {t("Start an application", "আবেদন শুরু করুন", "ابدأ طلبك")} ↗
          </Link>
          <Link className="glass" to="/track">
            {t("Track application", "আবেদন অনুসরণ করুন", "تتبع الطلب")} →
          </Link>
        </div>
        <div className="slideControls">
          <button
            type="button"
            aria-label={label("Previous scene")}
            onClick={() => {
              setPaused(true);
              setSlide((slide + slides.length - 1) % slides.length);
            }}
          >
            ←
          </button>
          <Link to={"/" + current.slug}>{label(current.name)}</Link>
          <button
            type="button"
            aria-label={label("Next scene")}
            onClick={() => {
              setPaused(true);
              setSlide((slide + 1) % slides.length);
            }}
          >
            →
          </button>
          <button
            type="button"
            aria-pressed={paused}
            onClick={() => setPaused(!paused)}
          >
            {label(paused ? "Play" : "Pause")}
          </button>
        </div>
      </div>
    </section>
  );
}
