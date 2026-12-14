import {soundEngine} from '../audio/SoundEngine';
export const click = (action: () => void) => () => {
    soundEngine.unlock();
    soundEngine.playUiClick();
    action();
  };
