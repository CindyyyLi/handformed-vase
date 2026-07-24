import Link from "next/link";

export default function Home() {
  return (
    <main className="landing-shell">
      <nav className="landing-nav" aria-label="Main navigation">
        <Link className="wordmark" href="/">
          Handformed<span className="brand-dot">.</span>
        </Link>
        <Link className="nav-cta" href="/studio">
          Open studio
        </Link>
      </nav>

      <section className="landing-hero">
        <div className="hero-copy">
          <p className="eyebrow">Form, refined by you</p>
          <h1>
            Shape objects
            <br />
            with feeling.
          </h1>
          <p className="hero-intro">
            A quiet digital studio for creating one-of-a-kind, 3D-printable
            vases. Begin with a balanced form, then make every curve your own.
          </p>
          <Link className="primary-cta" href="/studio">
            Start designing <span aria-hidden="true">↗</span>
          </Link>
          <div className="hero-footnote">
            <span>Parametric by design</span>
            <span>Print-aware from the start</span>
          </div>
        </div>

        <div className="hero-object" aria-label="Handformed vase preview">
          <div className="ambient-orbit orbit-one" />
          <div className="ambient-orbit orbit-two" />
          <div className="vase-shadow" />
          <div className="landing-vase">
            <div className="vase-rim" />
            <div className="vase-sheen" />
          </div>
          <div className="object-note note-top">
            <span>01</span> Shape the profile
          </div>
          <div className="object-note note-bottom">
            <span>02</span> Prepare to print
          </div>
        </div>
      </section>

      <section className="landing-principles" aria-label="Product principles">
        <article>
          <span>01</span>
          <h2>Intuitive shaping</h2>
          <p>
            Select a height and pull the form in or out. Nearby curves follow
            naturally.
          </p>
        </article>
        <article>
          <span>02</span>
          <h2>Real dimensions</h2>
          <p>
            Work in real measurements, with wall and base thickness always
            visible.
          </p>
        </article>
        <article>
          <span>03</span>
          <h2>Ready for making</h2>
          <p>
            Continuous checks help you create a form that can leave the screen.
          </p>
        </article>
      </section>
    </main>
  );
}
