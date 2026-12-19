import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Plus,
  X,
  Keyboard,
  LockKeyhole,
  FileText,
  AudioLines,
  MonitorUp,
  Copy,
  Laptop,
  Mic,
  WifiOff,
  MoveHorizontal,
  Menu,
} from 'lucide-react'
import Reader from './demo/Reader'
import './style.css'

const github = 'https://github.com/Abhishek-Sonje/peek'
const links = [
  ['demo', 'Demo'],
  ['features', 'Features'],
  ['setup', 'How it works'],
  ['faq', 'FAQ'],
]
const hash = '9e5ce4f2287328bb92f80f4d1de75e812bc0a9c86d13d69bf604c8b9d599e33f'

function Logo() {
  return (
    <a className="logo" href="#top" aria-label="Peek home">
      <img src="./eye.png" alt="" />
      peek
    </a>
  )
}

function Header() {
  const menu = useRef(null)
  const [current, setCurrent] = useState('')
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setCurrent(entry.target.id)
          else setCurrent((id) => (id === entry.target.id ? '' : id))
        }
      },
      { rootMargin: '-15% 0px -55%' },
    )
    links.forEach(([id]) => observer.observe(document.getElementById(id)))
    return () => observer.disconnect()
  }, [])
  const anchors = links.map(([id, name]) => (
    <a
      key={id}
      href={'#' + id}
      aria-current={current === id ? 'location' : undefined}
      onClick={() => {
        if (menu.current.open) menu.current.close()
      }}
    >
      {name}
    </a>
  ))
  return (
    <header className="nav">
      <Logo />
      <nav aria-label="Main">{anchors}</nav>
      <a href="#windows" className="pill small">
        Windows beta <ArrowUpRight size={16} />
      </a>
      <button className="burger" aria-label="Open navigation" onClick={() => menu.current.showModal()}>
        <Menu />
      </button>
      <dialog className="mobile" ref={menu} aria-label="Navigation">
        <button className="close" aria-label="Close navigation" onClick={() => menu.current.close()}>
          <X />
        </button>
        <nav>{anchors}</nav>
      </dialog>
    </header>
  )
}

function Comparison() {
  const [split, setSplit] = useState(68)
  return (
    <section id="features" className="shell section">
      <div className="section-title">
        <div>
          <span className="kicker">
            <MonitorUp />
            Screen sharing
          </span>
          <h2>
            You see the script.
            <br />
            <span>They see the slides.</span>
          </h2>
        </div>
        <p>
          Peek asks Windows to hide the reader from capture. Drag the divider to preview the effect. Results
          depend on your sharing app and capture mode. <a href="#capture">Check compatibility</a>
        </p>
      </div>
      <div className="slide" style={{ '--split': split + '%' }}>
        <div className="slide-copy" aria-hidden="true">
          Form
          <br />
          &amp; light<span>.</span>
        </div>
        <div className="clip">
          <img
            src="./reader.png"
            loading="lazy"
            alt="The Windows reader showing a sample script on top of a presentation"
          />
        </div>
        <span className="view-tag" hidden={split < 30}>
          Your view
        </span>
        <span className="view-tag other" hidden={split > 68}>
          Audience view
        </span>
        <div className="divider">
          <span>
            <MoveHorizontal />
          </span>
        </div>
        <input
          aria-label="Compare presenter and audience views"
          aria-valuetext={split + ' percent presenter view'}
          type="range"
          min="0"
          max="100"
          value={split}
          onChange={(e) => setSplit(+e.target.value)}
        />
      </div>
      <div className="compare-controls">
        <button onClick={() => setSplit(100)}>
          <ChevronRight /> Show my view
        </button>
        <button onClick={() => setSplit(0)}>
          Show audience view <ChevronLeft />
        </button>
      </div>
    </section>
  )
}

const commands = {
  F7: 'Start or pause the mic.',
  F8: 'Hide and pause. Press again to return with the mic off.',
  F9: 'Switch to the next script with the mic off.',
  'Ctrl + K': 'Find a script by title while the reader has focus.',
}

function Features() {
  const [key, setKey] = useState('F8')
  const [speed, setSpeed] = useState(150)
  const [paused, setPaused] = useState(false)
  const [word, setWord] = useState(2)
  const screenshot = useRef(null)

  const sample = 'Give the idea room to breathe.'.split(' ')
  useEffect(() => {
    if (paused) return
    const timer = setInterval(() => setWord((w) => (w + 1) % sample.length), 60000 / speed)
    return () => clearInterval(timer)
  }, [speed, paused])
  useEffect(() => {
    const query = matchMedia('(prefers-reduced-motion: reduce)')
    const change = () => {
      if (query.matches) setPaused(true)
    }
    change()
    query.addEventListener('change', change)
    return () => query.removeEventListener('change', change)
  }, [])
  return (
    <section className="shell section">
      <h2 className="reveal">
        {['Take your time.', 'Keep your place.'].map((line) => (
          <span key={line}>
            {line.split(' ').map((word, i) => (
              <span key={i}>{word} </span>
            ))}
          </span>
        ))}
      </h2>
      <div className="grid">
        <article className="tile pace-tile">
          <span className="kicker">
            <AudioLines />
            Voice Pace
          </span>
          <h3>From a pause to full speed.</h3>
          <p>
            Choose your reading speed. Peek advances when you speak and uses recent speech to settle on a nearby
            word when you pause.
          </p>
          <div className="sample" aria-hidden="true">
            {sample.map((w, i) => (
              <span key={i} className={i === word ? 'lit' : ''}>
                {w}{' '}
              </span>
            ))}
          </div>
          <div className="pace-options">
            {[110, 150, 190].map((s) => (
              <button key={s} aria-pressed={speed === s} onClick={() => setSpeed(s)}>
                {s} WPM
              </button>
            ))}
            <button className="hold" onClick={() => setPaused(!paused)}>
              {paused ? 'Resume' : 'Pause'}
            </button>
          </div>
        </article>
        <article className="tile offline">
          <span className="kicker">
            <LockKeyhole />
            Local speech processing
          </span>
          <h3>Go offline after setup.</h3>
          <p>Download Parakeet once. Peek processes speech on your GPU and keeps scripts on your PC.</p>
          <div className="offline-art" aria-hidden="true">
            <Mic />
            <em />
            <img src="./peek-app-icon.png" loading="lazy" alt="" />
            <em />
            <Laptop />
          </div>
          <div className="offline-caption">
            <WifiOff size={16} />
            Works offline
          </div>
        </article>
        <article className="tile library">
          <span className="kicker">
            <FileText />
            Script library
          </span>
          <h3>A script for every take.</h3>
          <p>
            Paste, import, edit and reorder scripts. Search by title or jump to the next one from the reader.
          </p>
          <button
            className="screenshot"
            aria-label="Enlarge the Windows Library screenshot"
            onClick={() => screenshot.current.showModal()}
          >
            <img
              src="./library.png"
              width="1059"
              height="804"
              alt="Peek Library with four example scripts and Opening remarks selected"
              loading="lazy"
            />
          </button>
          <dialog className="lightbox" aria-label="Library on Windows" ref={screenshot}>
            <button className="close" aria-label="Close screenshot" onClick={() => screenshot.current.close()}>
              <X />
            </button>
            <img
              src="./library.png"
              alt="Peek Library with four saved scripts and editing, import and presentation controls"
            />
          </dialog>
        </article>
        <article className="tile keys">
          <span className="kicker">
            <Keyboard />
            Custom shortcuts
          </span>
          <h3>Stay in the flow.</h3>
          <p>
            Keep your slides in focus. Try a key below to see what it does, then make it your own in Settings.
          </p>
          <div className="keyboard">
            {Object.keys(commands).map((k) => (
              <button key={k} aria-pressed={key === k} onClick={() => setKey(k)}>
                {k}
              </button>
            ))}
          </div>
          <p className="action" aria-live="polite">
            {commands[key]}
          </p>
        </article>
      </div>
    </section>
  )
}

const steps = [
  [
    'Set up once',
    'Install Peek on Windows and choose Download Parakeet in the Library. Keep the internet connected for the 477 MB model download.',
  ],
  [
    'Bring your script',
    'Paste your English text and choose Save script, or import a .txt file. Choose Present and drag the reader just below your webcam.',
  ],
  [
    'Start speaking',
    'Click Start mic or press F7. Pause naturally to hold your place. Press F7 again to stop listening, including after the last word.',
  ],
]

function Setup() {
  return (
    <section id="setup" className="section shell">
      <h2>Ready for your first take?</h2>
      <ol className="steps">
        {steps.map(([title, copy], i) => (
          <li key={title}>
            <span className="number">{i + 1}</span>
            <h3>{title}</h3>
            <p>{copy}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}

const questions = [
  [
    'hardware',
    'What do I need to run Peek?',
    'The beta targets Windows 11 x64. You need a microphone, a dedicated GPU with a working Vulkan driver, and enough free graphics memory to load the model. We tested on a GeForce GTX 1650 Ti. The installer is about 140 MB and the English model is a separate 477 MB download.',
  ],
  [
    'capture',
    'Will my audience see the reader?',
    <>
      Peek requests capture exclusion on Windows. Hands-on checks with OBS and Google Meet succeeded in the
      setups tested. Results can vary by app, version and capture mode. Look at a test recording or the
      receiving screen before sharing sensitive text.{' '}
      <a href={github + '/blob/main/docs/evidence/capture.json'}>View the capture test matrix</a>
    </>,
  ],
  [
    'privacy',
    'Where do my words go?',
    <>
      Peek keeps scripts and preferences in your Windows profile and stores Parakeet locally. Speech is
      processed on your PC using temporary audio buffers. Peek discards the audio after processing by default.
      The reader opens with the mic off. It keeps listening through pauses and at the final word until you stop
      it.
    </>,
  ],
  [
    'offline',
    'When do I need the internet?',
    'You need internet access to get the installer and download Parakeet inside Peek. Once the model is ready, you can open scripts and use voice tracking offline.',
  ],
  [
    'pace',
    'How fast can I speak?',
    'The Windows beta was tried at 110, 150 and 190 words per minute in OBS and Google Meet. Choose a comfortable speed and adjust it in 5 WPM steps as you read. Use the arrow keys in the reader to move a line at a time.',
  ],
  [
    'settings',
    'Can I adjust the reader?',
    'Change text size, pick a microphone, and set your default pace in Settings. Drag the reader to line it up with your webcam. Use F8 to hide it and return to the same word with the mic off.',
  ],
  [
    'languages',
    'Does Peek work on Mac or in other languages?',
    'This beta is for English scripts and speech on Windows. A Mac version is planned.',
  ],
  [
    'help',
    'How can I get help?',
    <>
      Check the <a href={github + '#windows-x64-beta-installer'}>Windows setup guide</a> or{' '}
      <a href={github + '/issues/new'}>report an issue</a>. Include the app version, Windows build and GPU
      model. Keep private scripts and recordings out of public reports.
    </>,
  ],
]
function FAQ() {
  useEffect(() => {
    const follow = () => {
      const target = document.getElementById(location.hash.slice(1))
      if (target?.tagName === 'DETAILS') target.open = true
      target?.scrollIntoView()
    }
    if (location.hash) follow()
    addEventListener('hashchange', follow)
    return () => removeEventListener('hashchange', follow)
  }, [])
  return (
    <section id="faq" className="shell section faq">
      <h2>
        Questions?
        <br />
        <span>Take a peek.</span>
      </h2>
      <div>
        {questions.map(([id, title, answer]) => (
          <details key={id} id={id}>
            <summary>
              {title}
              <Plus size={20} />
            </summary>
            <p>{answer}</p>
          </details>
        ))}
      </div>
    </section>
  )
}

function Release() {
  const notes = useRef(null)
  const [copied, setCopied] = useState(false)
  return (
    <section id="windows" className="shell section download">
      <img src="./peek-app-icon.png" width="88" height="88" alt="" />
      <h2>Peek for Windows</h2>
      <p>We’re testing 0.1.0-beta.5. The Windows download will open once we’ve verified the installer.</p>
      <button className="pill" onClick={() => notes.current.showModal()}>
        Read beta notes <ArrowUpRight size={18} />
      </button>
      <div className="specs">
        Windows 11 x64 · Dedicated Vulkan GPU
        <br />
        140 MB installer · 477 MB model · Internet for setup
      </div>
      <dialog ref={notes} className="release" aria-labelledby="notes-title">
        <button className="close" aria-label="Close release notes" onClick={() => notes.current.close()}>
          <X />
        </button>
        <span className="kicker">Windows x64 · Preview</span>
        <h3 id="notes-title">Peek 0.1.0-beta.5</h3>
        <p>
          Save scripts explicitly with Save script. Closing the Library quits Peek. The reader stays open at the
          last word until you leave it. Use F7 to stop the microphone.
        </p>
        <p>
          Scripts and preferences live in <code>%APPDATA%\Peek Live Reader - Voice Pace</code>. The model lives
          in <code>%LOCALAPPDATA%\Peek Voice Pace\models</code>.
        </p>
        <p>This candidate is unsigned. Its checksum applies only to this test build.</p>
        <button
          className="copy"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(hash)
              setCopied(true)
            } catch {
              document.getElementById('hash').select()
            }
          }}
        >
          {copied ? <Check /> : <Copy />}
          {copied ? 'Copied' : 'Copy SHA-256'}
        </button>
        <textarea readOnly aria-label="Candidate SHA-256" id="hash" value={hash} rows="2" />
        <a href={github + '/releases'}>
          Check public releases <ArrowUpRight size={16} />
        </a>
      </dialog>
    </section>
  )
}

function Footer() {
  const [sharing, setSharing] = useState(false)
  const footer = useRef(null)
  function follow(e) {
    const box = footer.current.getBoundingClientRect()
    footer.current.style.setProperty('--x', ((e.clientX - box.left) / box.width - 0.5) * 80 + '%')
    footer.current.style.setProperty('--y', ((e.clientY - box.top) / box.height - 0.5) * 65 + '%')
  }
  return (
    <footer ref={footer} onPointerMove={follow} className={sharing ? 'sharing' : ''}>
      <div className="shell">
        <div className="foot-links">
          <Logo />
          <a href="#privacy">Privacy</a>
          <a href={github + '/issues'}>
            Feedback <ArrowUpRight />
          </a>
          <a href="#top" className="back">
            Back to top <ArrowUp />
          </a>
        </div>
        <div className="curtain" aria-hidden="true">
          <div className="farewell">
            Just you and
            <br />
            your audience<span>.</span>
          </div>
          <div className="wordmark">
            p
            <div className="eyes">
              <i />
              <i />
            </div>
            k
          </div>
        </div>
        <div className="foot-links bottom">
          <span>© 2026 Peek</span>
          <button className="toggle" role="switch" aria-checked={sharing} onClick={() => setSharing(!sharing)}>
            Simulate screen share <span />
          </button>
        </div>
      </div>
    </footer>
  )
}

function App() {
  useEffect(() => {
    const words = document.querySelectorAll('.reveal>span>span')
    let frame
    function update() {
      const top = words[0].getBoundingClientRect().top
      const progress = (innerHeight * 0.94 - top) / (innerHeight * 0.37)
      words.forEach((word, i) => word.classList.toggle('ink', i / words.length < progress))
      frame = null
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update)
    }
    schedule()
    window.addEventListener('scroll', schedule)
    window.addEventListener('resize', schedule)
    return () => {
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      cancelAnimationFrame(frame)
    }
  }, [])
  return (
    <div id="top">
      <a href="#content" className="skip">
        Skip to content
      </a>
      <Header />
      <main id="content">
        <Reader />
        <Comparison />
        <Features />
        <Setup />
        <FAQ />
        <Release />
      </main>
      <Footer />
    </div>
  )
}

createRoot(document.getElementById('root')).render(<App />)
