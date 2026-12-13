#pragma once
#include <Windows.h>
#include <SimConnect.h>
#include <string_view>

// The desktop host owns the connection and uses the installed SDK's WASM-only enum.
// Call from the same thread that owns the SimConnect dispatch loop.
inline HRESULT PublishPilotStatus(HANDLE connection, SIMCONNECT_COMM_BUS_BROADCAST_TO wasmOnly,
                                  std::string_view frame) {
    if (!connection || frame.size() != 3 || frame[0] < '0' || frame[0] > '9')
        return E_INVALIDARG;
    for (int i = 1; i <= 2; ++i)
        if (frame[i] != '0' && !(frame[0] == '8' && frame[i] == '1')) return E_INVALIDARG;
    const char body[] = {frame[0], frame[1], frame[2], 0};
    return SimConnect_CallCommBusEvent(connection, "VFSS_DESKTOP_V1", wasmOnly, sizeof(body), body);
}
