#include <Windows.h>
#include <SimConnect.h>
#include <cstring>

// All SimConnect operations run on a single desktop worker, off the UI thread.
extern "C" int vfss_tick(const unsigned char* frame) {
    static HANDLE link = nullptr;
    static int daylight = -1;
    auto disconnect = []() {
        if (link) SimConnect_Close(link);
        link = nullptr;
        return daylight = -1;
    };
    if (!frame) return disconnect();
    if (!link) {
        if (FAILED(SimConnect_Open(&link, "vFSS Phone", nullptr, 0, nullptr, 0))) return disconnect();
        if (FAILED(SimConnect_AddToDataDefinition(link, 1, "E:TIME OF DAY", "Enum", SIMCONNECT_DATATYPE_INT32))
            || FAILED(SimConnect_RequestDataOnSimObject(link, 1, 1, SIMCONNECT_OBJECT_ID_USER,
                SIMCONNECT_PERIOD_SECOND))) return disconnect();
    }
    SIMCONNECT_RECV* event = nullptr;
    DWORD size = 0;
    for (int i = 0; i < 64 && SUCCEEDED(SimConnect_GetNextDispatch(link, &event, &size)); ++i) {
        if (!event || event->dwID == SIMCONNECT_RECV_ID_NULL) break;
        if (event->dwID == SIMCONNECT_RECV_ID_QUIT || event->dwID == SIMCONNECT_RECV_ID_EXCEPTION)
            return disconnect();
        if (event->dwID == SIMCONNECT_RECV_ID_SIMOBJECT_DATA && size >= sizeof(SIMCONNECT_RECV_SIMOBJECT_DATA)) {
            auto data = reinterpret_cast<SIMCONNECT_RECV_SIMOBJECT_DATA*>(event);
            if (data->dwRequestID == 1) daylight = data->dwData == 1 ? 1 : 0;
        }
    }
    const char status[] = {char(frame[0]), char(frame[1]), char(frame[2]), 0};
    if (FAILED(SimConnect_CallCommBusEvent(link, "VFSS_DESKTOP_V1", VFSS_WASM_TARGET,
                                           sizeof(status), status))) return disconnect();
    return daylight;
}
