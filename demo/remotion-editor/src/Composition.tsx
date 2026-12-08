import {AbsoluteFill, Html5Audio, OffthreadVideo, Sequence, interpolate, staticFile, useCurrentFrame} from 'remotion';
import {chapters, duration, timeline, type Edit, type Shot} from './timeline';

const ink = '#182a3b';
const muted = '#52697d';

function Take({shot}: {shot: Shot}) {
  const frame = useCurrentFrame();
  const zoom = shot.zoom ?? {from: 1, to: 1};
  const scale = shot.durationInFrames === 1 ? zoom.to : interpolate(frame,
    [0, shot.durationInFrames - 1], [zoom.from, zoom.to], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  return <>
    {/* Full-frame contain; even maximum zoom remains inside the reserved footage stage. */}
    <div style={{position: 'absolute', left: 84, top: 170, width: 1752, height: 760,
      transform: `scale(${scale})`, background: '#e4ebf3'}}>
      <OffthreadVideo src={staticFile(shot.src)} trimBefore={shot.trimBefore}
        durationInFrames={shot.durationInFrames} muted style={{width: '100%', height: '100%', objectFit: 'contain'}} />
    </div>
    {shot.callout ? <div style={{position: 'absolute', left: 60, top: 952, color: muted, fontSize: 24}}>
      EDITORIAL NOTE · {shot.callout}
    </div> : null}
  </>;
}

export function CrisisDemo(edit: Edit) {
  const frame = useCurrentFrame();
  const shots = timeline(edit);
  const active = shots.find(shot => frame >= shot.from && frame < shot.from + shot.durationInFrames)!;
  const caption = edit.captions.find(cue => frame >= cue.from && frame < cue.to);
  return <AbsoluteFill style={{background: 'linear-gradient(125deg, #f8f5fb, #e6eff9)', color: ink,
    fontFamily: 'Arial, sans-serif'}}>
    <div style={{position: 'absolute', left: 60, top: 22, fontSize: 19, letterSpacing: 1, color: muted}}>
      {edit.mode === 'smoke' ? 'RECORDER SMOKE · NOT A PRODUCT DEMO' : 'SYNTHETIC INCIDENT · EDITED REPLAY'}
      {' · LIVE REPLAY SEPARATE'}
    </div>
    <div style={{position: 'absolute', left: 60, top: 52, width: 680, fontSize: 28, lineHeight: 1.15,
      overflowWrap: 'anywhere', fontWeight: 700}}>{edit.title}</div>
    <div style={{position: 'absolute', right: 60, top: 58, width: 1040,
      display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 20, fontSize: 22}}>
      {chapters.map((chapter, i) => <span key={chapter} style={{color: active.chapter === chapter ? '#224fa2' : muted,
        fontWeight: active.chapter === chapter ? 700 : 400, overflowWrap: 'anywhere'}}>{i + 1} {edit.chapterTitles[chapter]}</span>)}
    </div>
    <div style={{position: 'absolute', left: 60, top: 122, fontSize: 18, color: muted}}>{edit.footageLabel}</div>
    {shots.map((shot, i) => <Sequence key={i} name={`${edit.chapterTitles[shot.chapter]} · ${shot.src}`}
      from={shot.from} durationInFrames={shot.durationInFrames}><Take shot={shot} /></Sequence>)}
    {caption ? <div style={{position: 'absolute', left: 60, right: 60, top: 994, height: 64,
      display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center',
      fontSize: 28, lineHeight: 1.15, color: '#ffffff', background: '#182a3b', padding: '0 20px'}}>
      {caption.text}
    </div> : null}
    {edit.narration ? <Sequence from={edit.narration.startFrame}
      durationInFrames={duration(edit) - edit.narration.startFrame} name="Supplied narration">
      <Html5Audio src={staticFile(edit.narration.src)} volume={edit.narration.volume} />
    </Sequence> : null}
  </AbsoluteFill>;
}
