import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export class ScaledBloomPass extends UnrealBloomPass {
  private fullWidth = 1;
  private fullHeight = 1;
  private scale = 1;

  setScale(scale: number) {
    this.scale = scale;
    this.setSize(this.fullWidth, this.fullHeight);
  }

  override setSize(width: number, height: number) {
    this.fullWidth = width;
    this.fullHeight = height;
    const s = this.scale > 0 ? this.scale : 1;
    super.setSize(Math.max(2, Math.round(width * s)), Math.max(2, Math.round(height * s)));
  }
}
