import { NB3DComponent, NB3DProperty, type GameScript } from "nb3d:script";

@NB3DComponent({ label: "角色动作" })
export class RunnerMotion implements GameScript {
	@NB3DProperty(AnimationPlayer, { label: "待机" })
	idle: AnimationPlayer | null = null;

	@NB3DProperty(AnimationPlayer, { label: "跑动" })
	run: AnimationPlayer | null = null;

	@NB3DProperty(AnimationPlayer, { label: "跳跃" })
	jump: AnimationPlayer | null = null;

	private current?: AnimationPlayer;
	private time = 0;

	onStart() {
		this.update(0, false, true);
	}

	update(dt: number, moving: boolean, grounded: boolean, sprint = false) {
		const next = !grounded ? this.jump : moving ? this.run : this.idle;
		if (!next) return;
		if (next !== this.current) {
			this.current = next;
			this.time = 0;
		}
		this.time += dt * (next === this.run && sprint ? 1.45 : 1);
		const duration = next.duration();
		if (duration > 0) next.seek(grounded ? this.time % duration : Math.min(this.time, duration));
	}
}
