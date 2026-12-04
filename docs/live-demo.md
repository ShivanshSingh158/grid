# Self-Healing Microgrid Live Demo

**Before the demo.** Start the local dashboard and open it in desktop Chrome or Edge. Pair the HC-05 and close any terminal using the serial port. Open the projector view with **Presentation** or **Fullscreen**. Keep a recorded JSON session handy for replay.

| Time | Operator action | What to point out |
| --- | --- | --- |
| 0:00 | Connect the HC-05 at 9600 baud and move a pot slightly. For a rehearsal, start Demo. | Both breakers are closed, K3 is open, and both lamps are on. The displayed amps come from the pots. |
| 0:25 | Raise Branch 1 above 3.00 A and hold it. | The countdown starts. When the fault flag arrives, K1 opens and K3 closes. The cyan path shows the backup feed from Branch 2 to Lamp 1. |
| 0:50 | Lower Branch 1. Lower both pots below 3.00 A and reset. | Lowering the current alone leaves K1 latched. The reset packet clears the latch. |
| 1:10 | Raise Branch 2 above 3.00 A. Once it trips, raise Branch 1 above 3.00 A. | The backup direction reverses on the single fault. Once both feeders trip, K3 is inhibited and both lamps go dark. |
| 1:35 | Lower both, reset, then use **Short spike** in Demo. | A brief overload clears without a trip. The chart and event log retain the sequence. |
| 1:55 | Stop recording and download JSON. Disconnect or stop Demo, then replay. | Scrub to replay the same fault, tie, and reset states. |

**Closing line.** The Arduino decides when to isolate a branch and engage the backup tie. The dashboard shows those commands as the packets arrive.
