import { useCallback, useEffect, useRef, useState } from 'react';
import { fmtDuration } from './api';
import { Icon } from './components';

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export default function VideoPlayer({
  src, poster, duration = 0, sizes = [], autoPlay = false, startAt = 0,
  onEnded, onTime, onPlayingChange,
}) {
  const wrapRef = useRef(null);
  const videoRef = useRef(null);
  const hideTimer = useRef(null);
  const lastTimeReport = useRef(0);

  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(startAt || 0);
  const [dur, setDur] = useState(duration || 0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(() => {
    try {
      const v = Number(localStorage.getItem('nx-vol'));
      return Number.isFinite(v) && v >= 0 && v <= 1 ? v : 0.9;
    } catch { return 0.9; }
  });
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [qualityIdx, setQualityIdx] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [menu, setMenu] = useState(null); // null | 'main' | 'quality' | 'speed'
  const [waiting, setWaiting] = useState(false);
  const [isPip, setIsPip] = useState(false);
  const [seekHover, setSeekHover] = useState(null);

  const sources = sizes && sizes.length
    ? sizes
    : [{ label: 'Source', url: src }];
  const activeSrc = sources[Math.min(qualityIdx, sources.length - 1)]?.url || src;

  const showControlsTemporarily = useCallback(() => {
    setShowControls(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      if (!document.fullscreenElement && videoRef.current && !videoRef.current.paused) setShowControls(false);
    }, 3000);
  }, []);

  useEffect(() => {
    showControlsTemporarily();
    return () => hideTimer.current && clearTimeout(hideTimer.current);
  }, [showControlsTemporarily]);

  // Apply current source, restoring position & rate when switching quality.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (startAt > 0 && Math.abs(v.currentTime - startAt) > 1) {
      try { v.currentTime = startAt; } catch { /* ignore */ }
    }
    v.playbackRate = rate;
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [activeSrc]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = volume;
    v.muted = muted;
    try { localStorage.setItem('nx-vol', String(volume)); } catch { /* ignore */ }
  }, [volume, muted]);

  useEffect(() => {
    const v = videoRef.current;
    if (v) v.playbackRate = rate;
  }, [rate]);

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused || v.ended) {
      const p = v.play();
      if (p && p.catch) p.catch(() => setPlaying(false));
    } else {
      v.pause();
    }
  }, []);

  const seekBy = useCallback((delta) => {
    const v = videoRef.current;
    if (!v) return;
    const d = v.duration || dur || 0;
    v.currentTime = Math.max(0, Math.min(d, (v.currentTime || 0) + delta));
    setCurrent(v.currentTime);
  }, [dur]);

  const toggleFullscreen = useCallback(async () => {
    const el = wrapRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if (videoRef.current?.webkitEnterFullscreen) {
        videoRef.current.webkitEnterFullscreen();
      }
    } catch { /* ignore */ }
  }, []);

  const togglePip = useCallback(async () => {
    const v = videoRef.current;
    if (!v || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await v.requestPictureInPicture();
    } catch { /* ignore */ }
  }, []);

  const changeQuality = (idx) => {
    const v = videoRef.current;
    const t = v?.currentTime || 0;
    const wasPlaying = v && !v.paused;
    setQualityIdx(idx);
    setMenu(null);
    // position restore handled by effect after src swap
    setTimeout(() => {
      const nv = videoRef.current;
      if (!nv) return;
      try { nv.currentTime = t; } catch { /* ignore */ }
      if (wasPlaying) nv.play().catch(() => {});
    }, 60);
  };

  const pct = dur > 0 ? Math.min(100, (current / dur) * 100) : 0;

  const seekFromEvent = (e, commit = true) => {
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setSeekHover(ratio);
    const t = ratio * (dur || 0);
    setCurrent(t);
    if (commit && videoRef.current) {
      try { videoRef.current.currentTime = t; } catch { /* ignore */ }
    }
  };

  const onKeyDown = (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    switch (e.key) {
      case ' ':
      case 'k': e.preventDefault(); togglePlay(); break;
      case 'ArrowRight': seekBy(5); break;
      case 'ArrowLeft': seekBy(-5); break;
      case 'j': seekBy(-10); break;
      case 'l': seekBy(10); break;
      case 'f': toggleFullscreen(); break;
      case 'm': setMuted((m) => !m); break;
      case 'ArrowUp': e.preventDefault(); setVolume((v) => Math.min(1, +(v + 0.05).toFixed(2))); break;
      case 'ArrowDown': e.preventDefault(); setVolume((v) => Math.max(0, +(v - 0.05).toFixed(2))); break;
      default: break;
    }
  };

  const pipSupported = typeof document !== 'undefined' && !!document.pictureInPictureEnabled;

  return (
    <div
      ref={wrapRef}
      className={`player ${fullscreen ? 'is-fullscreen' : ''} ${showControls ? 'show' : ''}`}
      tabIndex={0}
      onMouseMove={showControlsTemporarily}
      onMouseLeave={() => { if (playing && !menu) setShowControls(false); }}
      onKeyDown={onKeyDown}
      data-testid="player"
    >
      <video
        ref={videoRef}
        key={activeSrc}
        src={activeSrc}
        poster={poster || undefined}
        playsInline
        preload="metadata"
        autoPlay={autoPlay}
        className="video-el"
        onClick={togglePlay}
        onDoubleClick={toggleFullscreen}
        onPlay={() => { setPlaying(true); onPlayingChange?.(true); showControlsTemporarily(); }}
        onPause={() => { setPlaying(false); onPlayingChange?.(false); setShowControls(true); }}
        onWaiting={() => setWaiting(true)}
        onPlaying={() => { setWaiting(false); setPlaying(true); }}
        onCanPlay={() => setWaiting(false)}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (Number.isFinite(v.duration) && v.duration > 0) setDur(v.duration);
          v.volume = volume;
          v.muted = muted;
          if (startAt > 0 && startAt < (v.duration || dur) - 2) {
            try { v.currentTime = startAt; } catch { /* ignore */ }
          }
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          setCurrent(v.currentTime);
          if (onTime && Math.abs(v.currentTime - lastTimeReport.current) >= 5) {
            lastTimeReport.current = v.currentTime;
            onTime(v.currentTime, v.duration || dur);
          }
        }}
        onProgress={(e) => {
          const v = e.currentTarget;
          if (v.buffered.length && v.duration) {
            setBuffered((v.buffered.end(v.buffered.length - 1) / v.duration) * 100);
          }
        }}
        onEnded={() => {
          setPlaying(false);
          setShowControls(true);
          onEnded?.();
        }}
        onEnterPictureInPicture={() => setIsPip(true)}
        onLeavePictureInPicture={() => setIsPip(false)}
        onError={() => setWaiting(false)}
      >
        {sources.map((s) => (
          <source key={s.url} src={s.url} />
        ))}
      </video>

      {waiting && <div className="player-buffer"><span className="spinner" /></div>}

      {!playing && !waiting && (
        <button className="overlay-play" onClick={togglePlay} aria-label="Play video">
          <Icon name="play" size={34} />
        </button>
      )}

      <div className={`player-controls ${showControls || !playing ? 'visible' : 'hidden'}`}>
        <div
          className="progress"
          role="slider"
          aria-label="Seek"
          aria-valuemin={0}
          aria-valuemax={Math.floor(dur)}
          aria-valuenow={Math.floor(current)}
          tabIndex={0}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            seekFromEvent(e);
          }}
          onPointerMove={(e) => { if (e.buttons === 1) seekFromEvent(e); }}
          onPointerLeave={() => setSeekHover(null)}
          onClick={(e) => seekFromEvent(e)}
          data-testid="progress"
        >
          <div className="progress-buf" style={{ width: `${buffered}%` }} />
          <div className="progress-played" style={{ width: `${pct}%` }} />
          <div className="progress-thumb" style={{ left: `${pct}%` }} />
          {seekHover !== null && (
            <span className="progress-tip" style={{ left: `${seekHover * 100}%` }}>
              {fmtDuration(seekHover * dur)}
            </span>
          )}
        </div>

        <div className="ctrl-row">
          <button className="ctrl-btn" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'} data-testid="play-btn">
            <Icon name={playing ? 'pause' : 'play'} size={24} />
          </button>

          <div className="volume-wrap">
            <button className="ctrl-btn" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Unmute' : 'Mute'}>
              <Icon name={muted || volume === 0 ? 'mute' : 'volume'} size={22} />
            </button>
            <input
              className="slider vol-slider"
              type="range"
              min="0"
              max="1"
              step="0.02"
              value={muted ? 0 : volume}
              onChange={(e) => { setVolume(Number(e.target.value)); if (muted) setMuted(false); }}
              aria-label="Volume"
            />
          </div>

          <span className="time">{fmtDuration(current)} / {fmtDuration(dur)}</span>
          <span className="ctrl-spacer" />

          {sources.length > 1 && (
            <span className="quality-pill">{sources[qualityIdx]?.label}</span>
          )}

          <div className="menu-anchor">
            <button
              className="ctrl-btn"
              onClick={() => setMenu((m) => (m ? null : 'main'))}
              aria-label="Settings"
              data-testid="settings-btn"
            >
              <Icon name="settings" size={22} />
            </button>
            {menu === 'main' && (
              <div className="settings-menu" data-testid="settings-menu">
                <button className="menu-item" onClick={() => setMenu('quality')}>
                  <span>Quality</span>
                  <span className="menu-val">{sources[qualityIdx]?.label} <Icon name="chevronRight" size={14} /></span>
                </button>
                <button className="menu-item" onClick={() => setMenu('speed')}>
                  <span>Playback speed</span>
                  <span className="menu-val">{rate === 1 ? 'Normal' : `${rate}x`} <Icon name="chevronRight" size={14} /></span>
                </button>
              </div>
            )}
            {menu === 'quality' && (
              <div className="settings-menu" data-testid="quality-menu">
                <button className="menu-item menu-back" onClick={() => setMenu('main')}>
                  <Icon name="chevronLeft" size={16} /> Quality
                </button>
                {sources.map((s, i) => (
                  <button
                    key={s.url}
                    className={`menu-item ${i === qualityIdx ? 'active' : ''}`}
                    onClick={() => changeQuality(i)}
                  >
                    <span>{s.label}{s.source ? ' (source)' : ''}</span>
                    {i === qualityIdx && <Icon name="check" size={16} />}
                  </button>
                ))}
              </div>
            )}
            {menu === 'speed' && (
              <div className="settings-menu" data-testid="speed-menu">
                <button className="menu-item menu-back" onClick={() => setMenu('main')}>
                  <Icon name="chevronLeft" size={16} /> Playback speed
                </button>
                {SPEEDS.map((sp) => (
                  <button
                    key={sp}
                    className={`menu-item ${sp === rate ? 'active' : ''}`}
                    onClick={() => { setRate(sp); setMenu(null); }}
                  >
                    <span>{sp === 1 ? 'Normal' : `${sp}x`}</span>
                    {sp === rate && <Icon name="check" size={16} />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {pipSupported && (
            <button className={`ctrl-btn ${isPip ? 'on' : ''}`} onClick={togglePip} aria-label="Picture in picture" data-testid="pip-btn">
              <Icon name="pip" size={22} />
            </button>
          )}

          <button className="ctrl-btn" onClick={toggleFullscreen} aria-label="Fullscreen" data-testid="fullscreen-btn">
            <Icon name={fullscreen ? 'exitfull' : 'fullscreen'} size={22} />
          </button>
        </div>
      </div>
    </div>
  );
}
