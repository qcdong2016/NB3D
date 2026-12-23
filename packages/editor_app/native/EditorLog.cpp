#include "EditorLog.h"
#include "Log.h"
#include <spdlog/sinks/base_sink.h>
#include <deque>

namespace
{
class ConsoleSink final : public spdlog::sinks::base_sink<std::mutex>
{
public:
	std::vector<std::string> drain()
	{
		std::lock_guard lock(mutex_);
		std::vector<std::string> result;
		result.reserve(lines.size());
		while (!lines.empty()) {
			result.push_back(std::move(lines.front()));
			lines.pop_front();
		}
		return result;
	}

private:
	void sink_it_(const spdlog::details::log_msg& message) override
	{
		spdlog::memory_buf_t formatted;
		formatter_->format(message, formatted);
		const auto level = spdlog::level::to_string_view(message.level);
		std::string line(level.data(), level.size());
		line += '\t';
		line.append(formatted.data(), formatted.size());
		if (lines.size() == 500) lines.pop_front();
		lines.push_back(std::move(line));
	}

	void flush_() override {}
	std::deque<std::string> lines;
};

std::shared_ptr<ConsoleSink> consoleSink()
{
	static const auto sink = [] {
		initializeLogging();
		auto logger = spdlog::default_logger();
		for (const auto& terminal : logger->sinks()) terminal->set_level(logger->level());
		auto console = std::make_shared<ConsoleSink>();
		console->set_pattern("[%H:%M:%S] [%s:%#] %v");
		logger->sinks().push_back(console);
		logger->set_level(spdlog::level::trace);
		return console;
	}();
	return sink;
}
}

void editor_app_init(class App&)
{
	consoleSink();
}

std::vector<std::string> EditorLog::drain()
{
	return consoleSink()->drain();
}
