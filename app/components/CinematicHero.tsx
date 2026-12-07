import { useEffect, useState } from "react";
import { Link } from "react-router";
import { marketPath, serviceImages } from "../config/discovery";
import { services } from "../config/services";

import { useLabel, useText } from "./Language";
const slides = services.filter((s) => serviceImages[s.slug]);
export function CinematicHero({ filters = new URLSearchParams() }: { filters?: URLSearchParams }) {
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
          className="heroScene"
          fetchPriority={slide === 0 ? "high" : "auto"}
          src={"/images/" + serviceImages[current.slug] + ".webp"}
          alt=""
        />
      </picture>
      <div className="wrap heroText">
        <p className="eyebrow">
          <i />
          {t(
            "Country and work information",
            "দেশ ও কাজের তথ্য",
            "معلومات البلدان والعمل",
          )}
        </p>
        <h1>
          {t("Your future", "আপনার ভবিষ্যৎ", "مستقبلك")}
          <br />
          <em>{t("Beyond borders", "সীমানার ওপারে", "بلا حدود")}</em>
        </h1>
        <p className="intro">
          {t(
            "Compare destinations and work information. Get to know the agencies before taking your next step.",
            "দেশ ও কাজের তথ্য তুলনা করুন। এজেন্সির পরিচয় জেনে আপনার পরবর্তী পদক্ষেপ ঠিক করুন।",
            "قارن بين الوجهات ومعلومات العمل. تعرّف على الوكالات قبل اتخاذ خطوتك التالية.",
          )}
        </p>
        <div className="actions">
          <Link className="button" to={marketPath("/apply", filters)}>
            {t("Start an application", "আবেদন শুরু করুন", "ابدأ طلبك")} ↗
          </Link>
          <Link className="glass" to="/track">
            {t("Track application", "আবেদন অনুসরণ করুন", "تتبع الطلب")} →
          </Link>
        </div>
        <p className="heroDisclosure">{t("Illustrative images. Check availability before applying.", "ছবিগুলো প্রতীকী। আবেদনের আগে সেবার প্রাপ্যতা জেনে নিন।", "الصور توضيحية. تحقّق من توفر الخدمة قبل التقديم.")}</p>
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
          <Link to={marketPath("/" + current.slug, filters)}>{label(current.name)}</Link>
          <div className="sceneSelectors" role="group" aria-label={t("Choose a scene", "ছবি নির্বাচন", "اختيار مشهد")}>
            {slides.map((scene, index) => (
              <button type="button" key={scene.slug} aria-current={index === slide || undefined}
                aria-label={(index + 1) + " · " + label(scene.name)} onClick={() => { setPaused(true); setSlide(index); }}>
                {index + 1}
              </button>
            ))}
          </div>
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
