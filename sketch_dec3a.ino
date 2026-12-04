#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <SoftwareSerial.h>

// LCD: I2C address 0x27, 16 columns, 2 rows
LiquidCrystal_I2C lcd(0x27, 16, 2);

// Bluetooth Telemetry Configuration
// Pin 10 = Dummy RX (unused)
// Pin 11 = Arduino TX -> Connects to HC-05 RXD via 1k/2k voltage divider
#define BT_RX_DUMMY 10
#define BT_TX_PIN   11
SoftwareSerial BTSerial(BT_RX_DUMMY, BT_TX_PIN);

// Potentiometers: simulated current inputs
#define POT1 A0
#define POT2 A1

// Relay inputs (active-LOW relay modules)
#define RELAY1 4 // K1: Branch 1
#define RELAY2 5 // K2: Branch 2
#define RELAY3 6 // K3: Backup/tie switch
#define RESET_BUTTON 2

#define RELAY_ON LOW
#define RELAY_OFF HIGH

const float MAX_SIMULATED_CURRENT = 5.0; // 0 to 5 A display scale
const float FAULT_LIMIT = 3.0;           // simulated threshold
const unsigned long FAULT_DELAY = 1000;  // fault must persist 1 second

// Noise filter threshold: current must change by at least 0.08A to trigger transmission
const float CURRENT_DELTA_THRESHOLD = 0.08;

float current1 = 0.0;
float current2 = 0.0;

// State tracking variables for event-driven transmission
float lastSentCurrent1 = -99.0;
float lastSentCurrent2 = -99.0;
bool lastFault1 = false;
bool lastFault2 = false;
bool lastTie = false;

bool fault1 = false;
bool fault2 = false;
bool fault1Pending = false;
bool fault2Pending = false;
bool systemTripped = false;

unsigned long fault1Start = 0;
unsigned long fault2Start = 0;

float readSimulatedCurrent(byte pin) {
  int adc = analogRead(pin); // ADC: 0 to 1023
  return (adc / 1023.0) * MAX_SIMULATED_CURRENT;
}

void setRelay(byte pin, bool enabled) {
  digitalWrite(pin, enabled ? RELAY_ON : RELAY_OFF);
}

void showLCD(const char *line1, const char *line2) {
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print(line1);
  lcd.setCursor(0, 1);
  lcd.print(line2);
}

void applyRelayStates() {
  if (!systemTripped) {
    setRelay(RELAY1, true);
    setRelay(RELAY2, true);
    setRelay(RELAY3, false);
    return;
  }

  // Isolate only the branch/branches marked faulty
  setRelay(RELAY1, !fault1);
  setRelay(RELAY2, !fault2);

  // Enable backup/tie relay only when exactly one branch has faulted
  setRelay(RELAY3, fault1 != fault2);
}

void sendBluetoothTelemetry() {
  bool tieState = (fault1 != fault2);
  BTSerial.print("DATA,B1:");
  BTSerial.print(current1, 2);
  BTSerial.print(",B2:");
  BTSerial.print(current2, 2);
  BTSerial.print(",F1:");
  BTSerial.print(fault1);
  BTSerial.print(",F2:");
  BTSerial.print(fault2);
  BTSerial.print(",TIE:");
  BTSerial.println(tieState);

  // Update memory of last transmitted packet
  lastSentCurrent1 = current1;
  lastSentCurrent2 = current2;
  lastFault1 = fault1;
  lastFault2 = fault2;
  lastTie = tieState;
}

void setup() {
  Serial.begin(9600);    // Hardware USB Serial Monitor
  BTSerial.begin(9600);  // HC-05 Bluetooth Baud Rate

  pinMode(RELAY1, OUTPUT);
  pinMode(RELAY2, OUTPUT);
  pinMode(RELAY3, OUTPUT);
  pinMode(RESET_BUTTON, INPUT_PULLUP);

  // Put all relay outputs in the OFF state during startup
  setRelay(RELAY1, false);
  setRelay(RELAY2, false);
  setRelay(RELAY3, false);

  lcd.init();
  lcd.backlight();

  showLCD("SELF HEALING", "MICROGRID");
  BTSerial.println("SYSTEM: Self-Healing Microgrid Initialized");
  delay(1800);

  // Start in normal demonstration mode
  systemTripped = false;
  applyRelayStates();
  showLCD("SYSTEM STARTED", "B1+B2 NORMAL");
  BTSerial.println("STATUS: System Normal (B1 + B2 Active, Tie OFF)");
  delay(1200);

  // Transmit initial baseline state once
  current1 = readSimulatedCurrent(POT1);
  current2 = readSimulatedCurrent(POT2);
  sendBluetoothTelemetry();
}

void loop() {
  current1 = readSimulatedCurrent(POT1);
  current2 = readSimulatedCurrent(POT2);

  // Fault confirmation for Branch 1
  if (!fault1 && current1 > FAULT_LIMIT) {
    if (!fault1Pending) {
      fault1Pending = true;
      fault1Start = millis();
    }
    if (millis() - fault1Start >= FAULT_DELAY) {
      fault1 = true;
      fault1Pending = false;
      Serial.println("BRANCH 1 FAULT DETECTED");
      BTSerial.println("ALERT: BRANCH 1 FAULT DETECTED -> ISOLATING B1");
    }
  } else if (!fault1) {
    fault1Pending = false;
  }

  // Fault confirmation for Branch 2
  if (!fault2 && current2 > FAULT_LIMIT) {
    if (!fault2Pending) {
      fault2Pending = true;
      fault2Start = millis();
    }
    if (millis() - fault2Start >= FAULT_DELAY) {
      fault2 = true;
      fault2Pending = false;
      Serial.println("BRANCH 2 FAULT DETECTED");
      BTSerial.println("ALERT: BRANCH 2 FAULT DETECTED -> ISOLATING B2");
    }
  } else if (!fault2) {
    fault2Pending = false;
  }

  if (fault1 || fault2) {
    systemTripped = true;
  }

  // Manual reset handling
  if (digitalRead(RESET_BUTTON) == LOW) {
    if (current1 < FAULT_LIMIT && current2 < FAULT_LIMIT) {
      fault1 = false;
      fault2 = false;
      fault1Pending = false;
      fault2Pending = false;
      systemTripped = false;
      applyRelayStates();
      showLCD("SYSTEM RESET", "B1+B2 NORMAL");
      Serial.println("SYSTEM RESET: Restored normal mode");
      BTSerial.println("EVENT: Manual Reset Executed -> Normal Grid Restored");
      sendBluetoothTelemetry(); // Broadcast updated healthy state immediately
      delay(900);
    } else {
      showLCD("FAULT PRESENT", "RESET BLOCKED");
      Serial.println("RESET BLOCKED: Potentiometer reading still exceeds threshold");
      BTSerial.println("WARNING: Reset Rejected -> Fault Condition Still Active");
      delay(700);
    }
  }

  applyRelayStates();

  // LCD status display (updates continuously for on-board verification)
  if (!systemTripped) {
    lcd.setCursor(0, 0);
    lcd.print("B1:");
    lcd.print(current1, 1);
    lcd.print(" B2:");
    lcd.print(current2, 1);
    lcd.print(" ");
    lcd.setCursor(0, 1);
    lcd.print("SYSTEM NORMAL ");
  } else if (fault1 && !fault2) {
    showLCD("B1: ISOLATED", "B2: BACKUP CMD");
  } else if (fault2 && !fault1) {
    showLCD("B2: ISOLATED", "B1: BACKUP CMD");
  } else {
    showLCD("BOTH FAULTED", "BACKUP DISABLED");
  }

  // Evaluate transmission conditions:
  // 1. Current value on either branch shifts beyond analog deadband
  bool currentChanged = (abs(current1 - lastSentCurrent1) >= CURRENT_DELTA_THRESHOLD) ||
                        (abs(current2 - lastSentCurrent2) >= CURRENT_DELTA_THRESHOLD);

  // 2. Relay state or fault status toggles
  bool currentTie = (fault1 != fault2);
  bool stateChanged = (fault1 != lastFault1) || 
                      (fault2 != lastFault2) || 
                      (currentTie != lastTie);

  // Transmit over Bluetooth only if an event or noticeable change occurred
  if (currentChanged || stateChanged) {
    sendBluetoothTelemetry();
  }

  delay(150);
}