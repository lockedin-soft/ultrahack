import {Composition} from 'remotion';
import smoke from '../examples/smoke.json';
import {CrisisDemo} from './Composition';
import {FPS, duration, editSchema, validateMedia} from './timeline';
import {mediaDuration} from './metadata';

const defaults = editSchema.parse({...smoke, captions: []});

export function Root() {
  return <Composition id="CrisisDemo" component={CrisisDemo} width={1920} height={1080} fps={FPS}
    durationInFrames={duration(defaults)} defaultProps={defaults}
    calculateMetadata={async ({props, abortSignal}) => {
      const edit = editSchema.parse(props);
      await validateMedia(edit, (src, type) => mediaDuration(src, type, abortSignal));
      return {props: edit, durationInFrames: duration(edit), defaultCodec: 'h264', defaultPixelFormat: 'yuv420p'};
    }} />;
}
