#pragma once

struct JSRuntime;
struct JSContext;

bool qjsStart();
void qjsStop();
bool qjsLoad(const char* path);
JSRuntime* qjsRuntime();
JSContext* qjsContext();
