declare module "ejs" {
	export function render(template: string, data: object, options: {
		filename: string;
		root?: string;
		views?: string[];
		escape: (value: string) => string;
	}): string;
}
