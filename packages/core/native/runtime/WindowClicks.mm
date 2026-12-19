#import <AppKit/AppKit.h>
#include <SDL3/SDL.h>
#include <functional>

std::function<void()> monitorWindowDoubleClick(SDL_Window* window, std::function<void(SDL_Point)> onDoubleClick)
{
	auto* native = (__bridge NSWindow*)SDL_GetPointerProperty(SDL_GetWindowProperties(window),
		SDL_PROP_WINDOW_COCOA_WINDOW_POINTER, nullptr);
	id monitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskLeftMouseDown handler:^NSEvent*(NSEvent* event) {
		if (event.window == native && event.clickCount == 2)
		{
			const auto point = event.locationInWindow;
			onDoubleClick({int(point.x), int(native.contentView.bounds.size.height - point.y)});
		}
		return event;
	}];
	return [monitor] { [NSEvent removeMonitor:monitor]; };
}
