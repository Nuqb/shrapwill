import { useEffect, useRef, useState } from 'react';
import type { MediaAsset } from '../../types';
import { assetUrl } from '../../services/desktop/client';
import type { PropertyForm } from '../inspector/InspectorFields';
import { InspectorSlider } from '../inspector/InspectorSlider';
import { PinMap } from './PinMap';
import { PuppetWorkspace } from './PuppetWorkspace';
import { emptyRig, type PuppetRig, type PuppetPin, activeRig, maxPins, nodDegrees } from './rig';
import type { DrawingTool } from './LocalMotionMap';
import { PinSetup } from './PinSetup';
import { usePinSuggestions } from './usePinSuggestions';
import { linkDetected, removePin } from './pose';
import { PoseTimeline, type PoseClock } from './PoseTimeline';
import { PinName } from './PinName';
import { detailsMotion } from '../motion/expandCollapse';
import { Waypoints, Diamond, Scissors } from 'lucide-react';
import './puppet.css';

export function PuppetPanel({
  asset,
  form,
  play,
  clock,
}: {
  asset: MediaAsset;
  form: PropertyForm;
  play: () => void;
  clock: PoseClock;
}) {
  const rig = form.value.puppet ?? emptyRig;
  const connected = rig.preset === 'pose';
  const [auto, setAuto] = useState(true);
  const [page, setPage] = useState<'rig' | 'motion'>(() => (rig.pins.length ? 'motion' : 'rig'));
  const [preview, setPreview] = useState<number | null>(null);
  const previewing = preview !== null;
  const frame = preview ?? clock.frame;
  useEffect(() => {
    if (!previewing || !connected || form.disabled) {
      setPreview(null);
      return;
    }
    const start = performance.now(),
      from = clock.frame === clock.duration - 1 ? 0 : clock.frame;
    let id = 0;
    function tick(now: number) {
      const next = from + Math.floor(((now - start) * clock.fps) / 1000);
      if (next >= clock.duration) {
        setPreview(null);
        clock.seek(clock.duration - 1);
        return;
      }
      setPreview(next);
      id = requestAnimationFrame(tick);
    }
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [previewing, connected, form.disabled, clock.fps, clock.duration, clock.frame]);
  const seek = (f: number) => {
    setPreview(null);
    setPage('motion');
    clock.seek(f);
  };
  const [selected, select] = useState(0);
  const [ready, loaded] = useState(false);
  const [expanded, expand] = useState(false);
  const [tool, setTool] = useState<DrawingTool | null>(null);
  useEffect(() => {
    setTool(null);
  }, [form.value.puppet]);
  const image = useRef<HTMLImageElement>(null);
  const detection = usePinSuggestions(form.disabled);
  const reviewing = detection.suggestions.length > 0;
  const currentIndex = Math.min(selected, rig.pins.length - 1);
  const firstLocal = rig.pins.findIndex((p) => p.local);
  const index =
    rig.preset === 'local' && !rig.pins[currentIndex]?.local ? firstLocal : currentIndex;
  const pin = rig.pins[index];
  const cutoutOwner = rig.pins.find((p) => p.cutout);
  function switchPage(next: 'rig' | 'motion') {
    setTool(null);
    setPreview(null);
    detection.cancel();
    setPage(next);
    if (next === 'rig' && connected) clock.seek(0);
  }
  function independentPins() {
    return linkDetected(rig.pins).map(
      (p): PuppetPin => ({
        ...p,
        cycle:
          rig.preset === 'local' || !p.travel ? undefined : rig.preset === 'bob' ? 'bob' : 'sway',
        local: rig.preset === 'local' ? p.local : undefined,
      }),
    );
  }
  function update(next: Partial<PuppetRig>, draft = false) {
    if (form.disabled) return;
    const puppet = { ...rig, ...next };
    (draft ? form.onChange : form.onCommit)({ ...form.value, puppet });
  }
  const tunePin = (values: Partial<PuppetPin>, draft = false) =>
    update(
      {
        pins: rig.pins.map((p, i) => (i === index ? { ...p, ...values } : p)),
      },
      draft,
    );
  function slider(
    label: string,
    value: number,
    range: [number, number, number],
    unit: string,
    write: (n: number, draft: boolean) => void,
  ) {
    return (
      <InspectorSlider
        label={label}
        value={value}
        min={range[0]}
        max={range[1]}
        step={range[2]}
        unit={unit}
        disabled={form.disabled || reviewing}
        onChange={(n) => write(n, true)}
        onCommit={(n) => write(n, false)}
      />
    );
  }
  return (
    <PuppetWorkspace
      expanded={expanded}
      expand={(v) => {
        setPreview(null);
        expand(v);
      }}
      name={asset.name}
    >
      <fieldset className="puppet-panel" disabled={form.disabled}>
        <section className="puppet-placement">
          <PinMap
            poseTime={frame / clock.fps}
            autoKey={auto && page === 'motion'}
            playingPoses={previewing}
            expanded={expanded}
            tool={tool}
            cancelLocal={() => setTool(null)}
            finishLocal={(next) => {
              if (tool === 'direction' || tool === 'resize' || tool === 'cutout') tunePin(next);
              else if (rig.pins.length < maxPins) {
                update({ preset: connected ? 'pose' : 'local', pins: [...rig.pins, next] });
                select(rig.pins.length);
              }
              setTool(null);
            }}
            rig={rig}
            src={assetUrl(asset.previewPath || asset.path)}
            image={image}
            selected={reviewing ? -1 : index}
            pins={reviewing ? detection.suggestions : rig.pins}
            disabled={form.disabled || reviewing || detection.busy}
            select={select}
            change={(pins) => update({ pins })}
            loaded={loaded}
          />
          {connected && (
            <PoseTimeline
              clock={{ ...clock, frame, seek }}
              pin={pin}
              auto={auto}
              toggle={() => {
                setPreview(null);
                setAuto(!auto);
              }}
              playing={previewing}
              play={() => {
                setPage('motion');
                if (previewing) seek(frame);
                else setPreview(frame);
              }}
              remove={() =>
                tunePin({
                  keys: pin?.keys?.filter((k) => Math.round(k.time * clock.fps) !== frame),
                })
              }
            />
          )}
          <p>
            {tool === 'cutout'
              ? 'Trace the head on the original photo, then place its pivot at the neck.'
              : connected && !tool
                ? !auto || frame === 0
                  ? 'Click to add a pin linked to the selected pin. Move the playhead forward to pose it.'
                  : 'Drag a pin to key its position here. Other pins hold their own poses.'
                : (pin?.local?.nod && rig.preset === 'local') || tool === 'nod'
                  ? 'Fit the oval around the whole head. The small ring marks the neck pivot; the outer edge blends into the photo.'
                  : rig.preset === 'local' || tool
                    ? 'The oval limits which pixels move. Drag its center pin to reposition it.'
                    : ready
                      ? 'Click the photo to add a pin. Drag a pin to move it.'
                      : 'Waiting for a readable photo preview.'}
          </p>
        </section>
        <div className="puppet-settings">
          <nav className="puppet-workflow" aria-label="Puppet tools">
            <button aria-pressed={page === 'rig'} onClick={() => switchPage('rig')}>
              <Waypoints size={15} />
              Place pins
            </button>
            <button aria-pressed={page === 'motion'} onClick={() => switchPage('motion')}>
              <Diamond size={14} />
              Animate
            </button>
          </nav>
          {!connected && (
            <section>
              <h4>Connected pins</h4>
              <button
                disabled={reviewing || !!tool}
                onClick={() => update({ preset: 'pose', pins: independentPins() })}
              >
                Animate pins independently
              </button>
              <p>Give each pin its own movement and keyframes.</p>
            </section>
          )}
          {page === 'rig' && (
            <PinSetup
              detection={detection}
              hasPins={!!rig.pins.length}
              ready={ready}
              busy={!!tool}
              find={(subject, detail) => {
                if (image.current) void detection.find(image.current, subject, detail);
              }}
              accept={() => {
                update({
                  pins: connected ? linkDetected(detection.suggestions) : detection.suggestions,
                  preset: rig.preset === 'local' ? 'sway' : rig.preset,
                });
                select(0);
                detection.cancel();
              }}
            />
          )}
          {pin && !reviewing && (
            <section>
              <h4>
                Selected pin{' '}
                <small>
                  {index + 1} / {rig.pins.length}
                </small>
              </h4>
              <div className="puppet-fields">
                <select
                  aria-label="Selected pin"
                  disabled={!!tool}
                  value={index}
                  onChange={(e) => select(+e.target.value)}
                >
                  {rig.pins.map(
                    (p, i) =>
                      (rig.preset !== 'local' || p.local) && (
                        <option value={i} key={i}>
                          {p.label}
                        </option>
                      ),
                  )}
                </select>
                <button
                  disabled={!!tool}
                  onClick={() => {
                    const pins = removePin(rig.pins, index);
                    const firstLocal = pins.findIndex((p) => p.local);
                    update({
                      pins,
                      preset: rig.preset === 'local' && firstLocal < 0 ? 'sway' : rig.preset,
                    });
                    select(
                      rig.preset === 'local' ? Math.max(0, firstLocal) : Math.max(0, index - 1),
                    );
                  }}
                >
                  Remove pin
                </button>
              </div>
              <PinName
                key={index + ':' + pin.label}
                name={pin.label}
                save={(label) => tunePin({ label, joint: pin.joint ?? pin.label })}
                disabled={!!tool}
              />
              {connected && pin.parent !== undefined && (
                <p>Connected to {rig.pins[pin.parent]?.label}.</p>
              )}
              {!connected && (
                <details ref={detailsMotion}>
                  <summary>Advanced pin settings</summary>
                  {slider('Pin travel', Math.round(pin.travel * 100), [-100, 100, 1], '%', (n, d) =>
                    tunePin({ travel: n / 100 }, d),
                  )}
                  {rig.preset !== 'local' &&
                    slider(
                      'Influence radius',
                      Math.round(pin.radius * 100),
                      [4, 150, 1],
                      '%',
                      (n, d) => tunePin({ radius: n / 100 }, d),
                    )}
                  <p>Set travel to 0% to hold this point still.</p>
                </details>
              )}
              {(rig.preset === 'local' || connected) && pin.local && (
                <div className="puppet-actions">
                  <button disabled={!!tool} onClick={() => setTool('direction')}>
                    Edit direction
                  </button>
                  <button disabled={!!tool} onClick={() => setTool('resize')}>
                    Redraw area
                  </button>
                </div>
              )}
              {(rig.preset === 'local' || connected) &&
                pin.local?.nod &&
                slider(
                  'Head rotation',
                  nodDegrees(pin.local),
                  [-35, 35, 1],
                  '°',
                  (rotation, draft) => tunePin({ local: { ...pin.local!, rotation } }, draft),
                )}
              {rig.preset === 'local' && pin.local?.nod && (
                <p>
                  Use a negative angle for a face looking left and a positive angle for a face
                  looking right.
                </p>
              )}
            </section>
          )}
          {connected && pin && !reviewing && (
            <section className="puppet-cutout-controls">
              <h4>
                <Scissors size={15} />
                {pin.cutout ? 'Rigid cutout' : 'Isolate a moving part'}
              </h4>
              <p>
                {pin.cutout
                  ? 'The outline moves as one piece around your pivot.'
                  : 'For a head, trace around the hair, ears, and chin so the face keeps its shape.'}
              </p>
              <div className="puppet-actions">
                <button
                  className="puppet-primary"
                  disabled={!!tool || (!!cutoutOwner && !pin.cutout) || !ready}
                  onClick={() => {
                    setPreview(null);
                    setTool('cutout');
                  }}
                >
                  {pin.cutout ? 'Redraw outline' : 'Outline cutout'}
                </button>
                {pin.cutout && (
                  <button
                    disabled={!!tool}
                    onClick={() =>
                      tunePin({
                        cutout: undefined,
                        cycle: pin.cycle === 'nod' ? undefined : pin.cycle,
                      })
                    }
                  >
                    Remove outline
                  </button>
                )}
              </div>
              {cutoutOwner && !pin.cutout && (
                <p>The photo’s cutout belongs to {cutoutOwner.label}.</p>
              )}
              {pin.cutout && page === 'rig' && (
                <p>Switch to Animate to drag a pose or apply Head nod.</p>
              )}
            </section>
          )}
          {page === 'rig' && connected && rig.pins.length > 0 && (
            <section>
              <button className="puppet-primary" onClick={() => switchPage('motion')}>
                Animate pins →
              </button>
            </section>
          )}
          {page === 'motion' && (
            <>
              <section>
                <h4>{pin ? 'Animate ' + pin.label : 'Animate a pin'}</h4>
                <p>
                  {pin
                    ? 'Set a time below the photo and drag the pin to create a keyframe, or choose a repeating motion.'
                    : 'Place or find a pin to start animating.'}
                </p>
                <div className="puppet-actions">
                  {(['sway', 'bob'] as const).map((name) => (
                    <button
                      key={name}
                      aria-pressed={connected ? pin?.cycle === name : rig.preset === name}
                      disabled={!!tool || reviewing || !pin}
                      onClick={() =>
                        connected
                          ? tunePin({ cycle: name, local: undefined, travel: 1 })
                          : update({
                              preset: 'pose',
                              pins: independentPins().map((p, i) =>
                                i === index
                                  ? { ...p, cycle: name, local: undefined, travel: 1 }
                                  : p,
                              ),
                            })
                      }
                    >
                      {name === 'sway' ? 'Sway' : 'Bob'}
                    </button>
                  ))}
                  {connected && (
                    <button
                      disabled={!pin || reviewing || !!tool}
                      aria-pressed={
                        pin?.cycle === 'hold' ||
                        (!!pin && !pin.cycle && !pin.local && !pin.keys?.length)
                      }
                      onClick={() => tunePin({ cycle: 'hold', local: undefined })}
                    >
                      Hold still
                    </button>
                  )}
                  {connected && !!pin?.keys?.length && (
                    <button aria-pressed={!pin.cycle} onClick={() => tunePin({ cycle: undefined })}>
                      Keyframes
                    </button>
                  )}
                  {firstLocal >= 0 && !connected && rig.preset !== 'local' && (
                    <button
                      disabled={!!tool || reviewing}
                      onClick={() => {
                        update({ preset: 'local' });
                        select(firstLocal);
                      }}
                    >
                      Use saved areas
                    </button>
                  )}
                </div>
                {connected && <h4>{pin?.cutout ? 'Cutout motion' : 'Draw a motion area'}</h4>}
                <div className="puppet-actions">
                  {(['nod', 'custom'] as const).map((mode) => (
                    <button
                      key={mode}
                      disabled={
                        !ready ||
                        reviewing ||
                        detection.busy ||
                        !!tool ||
                        (rig.pins.length >= maxPins && !(pin?.cutout && mode === 'nod'))
                      }
                      aria-pressed={
                        tool === mode ||
                        (mode === 'nod' && pin?.cycle === 'nod') ||
                        (rig.preset === 'local' &&
                          !!pin?.local &&
                          pin.local.nod === (mode === 'nod'))
                      }
                      onClick={() => {
                        if (pin?.cutout && mode === 'nod') {
                          setAuto(true);
                          tunePin({ cycle: 'nod', local: undefined });
                        } else setTool(mode);
                      }}
                    >
                      {mode === 'nod' ? 'Head nod' : 'Custom motion'}
                    </button>
                  ))}
                </div>
                {pin?.cutout && pin.cycle === 'nod' ? (
                  slider('Nod angle', pin.cutout.angle, [-35, 35, 1], '°', (angle, draft) =>
                    tunePin({ cutout: { ...pin.cutout!, angle } }, draft),
                  )
                ) : (
                  <p>
                    {pin?.cutout
                      ? 'Head nod rotates the cutout around its pivot.'
                      : 'Head nod uses a soft oval. Custom motion lets you draw an area and set its direction.'}
                  </p>
                )}
                {!connected && (
                  <>
                    {slider('Amount', Math.round(rig.amount * 100), [0, 100, 1], '%', (n, d) =>
                      update({ amount: n / 100 }, d),
                    )}
                    {slider('Cycle length', rig.period, [0.4, 10, 0.1], 's', (n, d) =>
                      update({ period: n }, d),
                    )}
                  </>
                )}
                <div className="puppet-actions">
                  {(!expanded || !connected) && (
                    <button disabled={!activeRig(rig)} onClick={play}>
                      Play from clip start
                    </button>
                  )}
                  {form.value.puppet && (
                    <button
                      onClick={() => {
                        detection.cancel();
                        setTool(null);
                        form.onCommit({ ...form.value, puppet: undefined });
                      }}
                    >
                      Clear puppet
                    </button>
                  )}
                </div>
              </section>
            </>
          )}
        </div>
      </fieldset>
    </PuppetWorkspace>
  );
}
