import { createSignal, For, Show } from "solid-js";
import { VibeComponent, type GameScript, type ScriptContext } from "vibe:script";
import { Action, Back, row, screen } from "../Common";

const full = 0b111111111;
const levels = [[0, 8], [1, 3, 7], [0, 2, 4, 7], [0, 1, 4, 5, 8]];

// Each move is its own inverse. Applying moves to a solved board always gives a solvable puzzle.
function toggle(board: number, cell: number) {
	const bit = 1 << cell;
	let mask = bit | (bit << 3) | (bit >> 3);
	if (cell % 3 !== 0) mask |= bit >> 1;
	if (cell % 3 !== 2) mask |= bit << 1;
	return (board ^ mask) & full;
}

@VibeComponent({ id: "star-grid", label: "SolidJS 网格交互" })
export class StarGrid implements GameScript {
	render({ openScene }: ScriptContext) {
		const [level, setLevel] = createSignal(0);
		const [moves, setMoves] = createSignal(0);
		const [board, setBoard] = createSignal(levels[0].reduce(toggle, full));
		const won = () => board() === full;

		function start(index: number) {
			setLevel(index);
			setBoard(levels[index].reduce(toggle, full));
			setMoves(0);
		}

		function play(cell: number) {
			if (won()) return;
			setBoard(value => toggle(value, cell));
			setMoves(value => value + 1);
		}

		return <div id="star-grid" style={screen}>
			<div style={{ ...row, "align-self": "stretch", padding: "10px", "justify-content": "space-between" }}>
				<Back openScene={openScene} />
					<span style={{ "font-size": "22px" }}>SolidJS 网格交互</span>
			</div>
			<div style={{ "flex-grow": 1 }} />
			<div style={{ gap: "9px", "align-items": "center", padding: "8px" }}>
				<span style={{ "font-size": "14px", color: "#a7bbd6" }}>点击翻转当前格和上下左右邻格，点亮九格过关。</span>
				<div style={{ ...row, width: "248px", "justify-content": "space-between", color: "#80e8d3" }}>
					<span id="grid-level">{`第 ${level() + 1} / ${levels.length} 关`}</span>
					<span id="grid-moves">{`${moves()} 步`}</span>
				</div>
				<div style={{ gap: "10px" }}>
					<For each={[0, 3, 6]}>{offset =>
						<div style={row}>
							<For each={[offset, offset + 1, offset + 2]}>{cell => {
								const lit = () => Boolean(board() & (1 << cell));
								const [hover, setHover] = createSignal(false);
								return <button id={"cell-" + cell} aria-pressed={lit()} onClick={() => play(cell)}
									onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
									style={{
										width: "76px", height: "76px", "border-radius": "14px", "border-width": "2px",
										"background-color": lit() ? "#80e8d3" : "#18263d",
										"border-color": hover() ? "#ffffff" : lit() ? "#80e8d3" : "#2b415f",
										"align-items": "center", "justify-content": "center",
									}}>
									<div style={{ width: "12px", height: "12px", "border-radius": "6px",
										"background-color": lit() ? "#f3fffc" : "#35496a" }} />
								</button>;
							}}</For>
						</div>
					}</For>
				</div>
				<div style={row}>
					<Action id="grid-reset" label="重新开始" click={() => start(level())} />
					<Show when={won()}>
						<span style={{ color: "#80e8d3" }}>全部点亮！</span>
						<Action id="grid-next" active label={level() + 1 === levels.length ? "再玩一次" : "下一关"}
							click={() => start((level() + 1) % levels.length)} />
					</Show>
				</div>
			</div>
			<div style={{ "flex-grow": 1 }} />
		</div>;
	}
}
