#include <windows.h>
#include <delayimp.h>
#include <cstring>

namespace {

FARPROC WINAPI loadHost(unsigned event, DelayLoadInfo* info)
{
	if (event != dliNotePreLoadLibrary || _stricmp(info->szDll, "node.exe") != 0)
		return nullptr;
	return reinterpret_cast<FARPROC>(GetModuleHandleW(nullptr));
}

}

// The vcpkg Node-API import library names node.exe. Resolve it from Bun instead.
extern "C" const PfnDliHook __pfnDliNotifyHook2 = loadHost;
