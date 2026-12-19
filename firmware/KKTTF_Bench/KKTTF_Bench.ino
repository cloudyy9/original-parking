// Tabletop model only. Start with all lanes clear and empty.
// Implementation lives in a .cpp to avoid Arduino's automatic prototypes.
void startBench();
void pollBench();
void setup() { startBench(); }
void loop() { pollBench(); }
