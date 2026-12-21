import { useEffect, useRef, useState } from 'react'
import { Pause, Play, Minus, Plus, RotateCcw, Eye, EyeOff, Maximize, Minimize, SkipForward } from 'lucide-react'
import { Stage } from '../kit/stage'
import type { Act } from '../kit/act'
import { useReducedMotion } from '../kit/reduced-motion'
import './reader.css'

const scripts = [
  [
    'Every great story starts with a question.',
    'What if we could change the way',
    'we see the world around us?',
    'Let’s start with a different perspective.',
  ],
  [
    'Welcome back to the studio.',
    'Today we’re opening the doors',
    'to the team behind the scenes.',
    'Let me show you around.',
  ],
  [
    'Thanks for being here today.',
    'I’ll leave you with one thought.',
    'The next chapter is yours to write.',
    'See you next time.',
  ],
].map((lines) => lines.map((line) => line.split(' ')))

const start = { index: 0, line: 0, word: 2, holding: false, done: false }
const beginning = { ...start, word: 0 }
const waveform = [6, 11, 18, 12, 6, 16, 22, 14, 9, 16, 10, 5]

function advance(s: typeof start) {
  const lines = scripts[s.index]
  if (s.word + 1 < lines[s.line].length) return { ...s, word: s.word + 1 }
  if (s.line + 1 === lines.length) return { ...s, done: true }
  if (s.line === 0 && !s.holding) return { ...s, holding: true }
  return { ...s, word: 0, line: s.line + 1, holding: false }
}

export default function Reader() {
  const reduced = useReducedMotion()
  const [manual, setManual] = useState<boolean | null>(null)
  const [speed, setSpeed] = useState(150)
  const [scene, setScene] = useState(start)
  const [hidden, setHidden] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [fullscreenAvailable, setFullscreenAvailable] = useState(false)
  const frame = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(true)
  const playing = (manual ?? !reduced) && !scene.done
  const talking = playing && !scene.holding

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer.observe(frame.current!)
    setFullscreenAvailable(document.fullscreenEnabled)
    const changed = () => setExpanded(document.fullscreenElement === frame.current)
    document.addEventListener('fullscreenchange', changed)
    return () => {
      observer.disconnect()
      document.removeEventListener('fullscreenchange', changed)
    }
  }, [])

  useEffect(() => {
    if (!visible || !playing) return
    const timer = window.setTimeout(() => setScene(advance), scene.holding ? 1650 : 60000 / speed)
    return () => clearTimeout(timer)
  }, [scene, playing, visible, speed])

  function restart(next = false) {
    setScene({ ...beginning, index: (scene.index + Number(next)) % scripts.length })
    setHidden(false)
    setManual(true)
  }
  function toggle() {
    if (scene.done) restart()
    else setManual(!playing)
  }
  function enterDemo() {
    restart()
    frame.current?.scrollIntoView({ block: 'center' })
    frame.current?.querySelector('.control-play')?.focus({ preventScroll: true })
  }

  const lines = scripts[scene.index]
  const firstLine = Math.min(scene.line, lines.length - 2)
  const status = scene.done ? 'Last word' : !playing ? 'Paused' : scene.holding ? 'Holding' : 'Listening'
  return (
    <>
      <div className="intro shell">
        <h1>
          Never break eye contact<span>.</span>
        </h1>
        <p>
          Peek is a Windows teleprompter that follows your voice offline and keeps your script just below the camera.
        </p>
        <button className="pill hero-action" onClick={enterDemo}>
          <Play size={16} fill="currentColor" /> Try the demo
        </button>
      </div>
      <div
        ref={frame}
        className="demo shell"
        id="demo"
        role="region"
        aria-label="Interactive reader demo with simulated speech"
      >
        <div className="monitor">
          <div className="lens" aria-hidden="true">
            <i />
          </div>
          <div className="feed" aria-hidden="true">
            <Stage
              width={1024}
              height={508}
              compact={{ below: 600, width: 358, height: 372 }}
              theme="dark"
              className="peek-scene"
              fidelity="realistic"
              fill
              accent="#ff4d1a"
              initial={{ settled: false }}
              poster={{ settled: true }}
              play="once"
              script={arrival}
            >
              {({ settled }) => (
                <>
                  <img className="presenter" alt="" src="./presenter.webp" />
                  <div className="teleprompter" data-hidden={hidden} data-settled={settled}>
                    <div className="telemetry">
                      <span className="signal">
                        <img src="./eye.png" alt="" />
                        <span className="statuses">
                          {['Paused', 'Listening', 'Holding', 'Last word'].map((label) => (
                            <span key={label} aria-hidden={status !== label}>
                              {label}
                            </span>
                          ))}
                        </span>
                      </span>
                      <span className="spectrum" data-live={talking}>
                        {waveform.map((height, i) => (
                          <i key={i} style={{ height, animationDelay: -i * 0.13 + 's' }} />
                        ))}
                      </span>
                      <span>{speed} WPM</span>
                    </div>
                    <div className="lines">
                      {lines.map((words, i) => (
                        <div
                          key={words.join(' ')}
                          className="phrase"
                          data-current={scene.line === i}
                          aria-hidden={i < firstLine || i > firstLine + 1}
                          style={{ transform: 'translateY(' + (i > firstLine ? 1.32 : 0) + 'em)' }}
                        >
                          {words.map((word, j) => (
                            <span key={j} className={scene.word === j ? 'active' : ''}>
                              {word}{' '}
                            </span>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </Stage>
          </div>
          <div className="corner-label">
            <i />
            {hidden ? 'Audience view' : 'Your view'}
          </div>
          {fullscreenAvailable && (
            <button
              className="fullscreen"
              aria-label={expanded ? 'Exit full screen' : 'Full screen demo'}
              onClick={() => (expanded ? document.exitFullscreen() : frame.current?.requestFullscreen())}
            >
              {expanded ? <Minimize /> : <Maximize />}
            </button>
          )}
          <div className="controller">
            <button
              aria-label={scene.done ? 'Replay demo' : playing ? 'Pause demo' : 'Resume demo'}
              onClick={toggle}
              className="control-play"
            >
              {scene.done ? (
                <RotateCcw />
              ) : playing ? (
                <Pause fill="currentColor" />
              ) : (
                <Play fill="currentColor" />
              )}
            </button>
            <button aria-label="Next sample script" title="Next sample script" onClick={() => restart(true)}>
              <SkipForward />
            </button>
            <div className="pace">
              <button aria-label="Read slower" disabled={speed <= 110} onClick={() => setSpeed(speed - 5)}>
                <Minus />
              </button>
              <output>{speed} WPM</output>
              <button aria-label="Read faster" disabled={speed >= 190} onClick={() => setSpeed(speed + 5)}>
                <Plus />
              </button>
            </div>
            <button
              className="view"
              aria-label={hidden ? 'Show reader' : 'Hide reader'}
              onClick={() => setHidden(!hidden)}
            >
              {hidden ? <Eye /> : <EyeOff />}
              <span>{hidden ? 'Show reader' : 'Hide reader'}</span>
            </button>
          </div>
        </div>
        <div className="demo-note">
          Simulated speech <b>·</b> Your camera and microphone stay off
        </div>
      </div>
    </>
  )
}

// The overlay docks as a single object. The reader controls own playback after that.
async function arrival(act: Act<{ settled: boolean }>) {
  await act.wait(160)
  await act.set({ settled: true })
  await act.wait(550)
}
