import { describe, it, expect, beforeEach } from 'vitest';
import * as Engine from './engine';

describe('Edit Engine (Paper.js version)', () => {
  beforeEach(() => {
    Object.assign(Engine.settings, JSON.parse(JSON.stringify(Engine.defaultSettings)));
  });

  it('should initialize with default settings', () => {
    expect(Engine.settings.activeTool).toBe("select");
  });

  it('rotates and flips items around the center of the workspace', () => {
    const paper = require('paper');
    const scope = new paper.PaperScope();
    scope.setup(new paper.Size(800, 600));
    Engine.setPaperScope(scope);

    Engine.settings.fabricDimensions = { width: 10, length: 20, unit: "in" };
    // Workspace center in px: (10 * 96 / 2, 20 * 96 / 2) = (480, 960)
    const center = Engine.getWorkspaceCenter();
    expect(center.x).toBe(480);
    expect(center.y).toBe(960);

    const path = new scope.Path.Circle(new scope.Point(480, 860), 10);
    expect(path.position.x).toBe(480);
    expect(path.position.y).toBe(860);

    // Rotate 90 deg clockwise around center (480, 960)
    // (480, 860) has delta (0, -100). Rotated 90 deg cw -> (100, 0) -> (580, 960)
    Engine.rotate90();
    expect(Math.round(path.position.x)).toBe(580);
    expect(Math.round(path.position.y)).toBe(960);

    // Flip horizontal around center (480, 960)
    // (580, 960) has delta (+100, 0) from 480. Flipped -> 480 - 100 = 380
    Engine.flipHorizontal();
    expect(Math.round(path.position.x)).toBe(380);
    expect(Math.round(path.position.y)).toBe(960);

    // Flip vertical around center (480, 960)
    // (380, 960) y delta is 0 -> remains 960
    Engine.flipVertical();
    expect(Math.round(path.position.x)).toBe(380);
    expect(Math.round(path.position.y)).toBe(960);
  });
});
