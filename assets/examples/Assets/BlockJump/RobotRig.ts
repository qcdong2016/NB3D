function setEuler(node: Node | undefined, euler: Vector3) {
	if (node) node.euler = euler;
}

function findNode(root: Node, path: string): Node | undefined {
	let current: Node | undefined = root;
	for (const name of path.split("/")) {
		current = current && Array.from({ length: current.childCount() }, (_, i) => current!.child(i))
			.find(child => child?.name() === name);
	}
	return current;
}

export class RobotRig {
	private leftArm?: Node;
	private rightArm?: Node;
	private leftLeg?: Node;
	private rightLeg?: Node;
	private leftElbow?: Node;
	private rightElbow?: Node;
	private leftKnee?: Node;
	private rightKnee?: Node;

	constructor(node: Node) {
		this.leftArm = findNode(node, "Visual/LeftArmPivot") ?? undefined;
		this.rightArm = findNode(node, "Visual/RightArmPivot") ?? undefined;
		this.leftElbow = findNode(node, "Visual/LeftArmPivot/LeftElbow") ?? undefined;
		this.rightElbow = findNode(node, "Visual/RightArmPivot/RightElbow") ?? undefined;
		this.leftLeg = findNode(node, "Visual/LeftLegPivot") ?? undefined;
		this.rightLeg = findNode(node, "Visual/RightLegPivot") ?? undefined;
		this.leftKnee = findNode(node, "Visual/LeftLegPivot/LeftKnee") ?? undefined;
		this.rightKnee = findNode(node, "Visual/RightLegPivot/RightKnee") ?? undefined;
	}

	pose(swing: number, grounded: boolean) {
		const airborne = !grounded;
		setEuler(this.leftArm, new Vector3(airborne ? -0.72 : -swing * 0.78, 0, 0));
		setEuler(this.rightArm, new Vector3(airborne ? -0.72 : swing * 0.78, 0, 0));
		setEuler(this.leftElbow, new Vector3(airborne ? -0.42 : Math.max(0, swing) * 0.35, 0, 0));
		setEuler(this.rightElbow, new Vector3(airborne ? -0.42 : Math.max(0, -swing) * 0.35, 0, 0));
		setEuler(this.leftLeg, new Vector3(airborne ? -0.4 : swing, 0, 0));
		setEuler(this.rightLeg, new Vector3(airborne ? -0.4 : -swing, 0, 0));
		setEuler(this.leftKnee, new Vector3(airborne ? 0.68 : Math.max(0, -swing) * 0.55, 0, 0));
		setEuler(this.rightKnee, new Vector3(airborne ? 0.68 : Math.max(0, swing) * 0.55, 0, 0));
	}
}
