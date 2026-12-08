# CFI Written Prep draft: Secondary flight controls

Three original, applied questions for ground study. Not live FAA questions or a claim of equivalent exam difficulty. No chart or supplement figure is needed. Use the aircraft’s approved documents for actual system operation and procedures.

**Standard:** [Flight Instructor for Airplane Category ACS, FAA-S-ACS-25, Area II Task E, printed p. 12](https://www.faa.gov/training_testing/testing/acs/cfi_airplane_acs_25.pdf#page=19), `AI.II.E.K1b` (secondary flight controls). **Source:** [Pilot’s Handbook of Aeronautical Knowledge, FAA-H-8083-25C, Chapter 6](https://www.faa.gov/sites/faa.gov/files/08_phak_ch6.pdf). Three-choice format checked against the [public FIA sample](https://www.faa.gov/sites/faa.gov/files/training_testing/testing/test_questions/fia_questions.pdf). The ACS is a practical-test reference, not a claim about which items appear on the written test.

## 1. Fowler flap: Area or camber?

**Draft ID:** `PD-CFI-SECCTRL-FOWLER` · PHAK p. 6-9

On a cutaway, the instructor moves a trailing-edge flap aft along a track and then down. A learner says the motion only changes wing camber. What should the instructor point out?

A. Downward deflection adds wing area; aft travel opens a gap but does not extend the wing chord.

B. Aft travel increases the exposed wing chord and area; downward deflection increases camber.

C. Aft travel primarily increases wing span; downward deflection increases the area without changing camber.

**Answer: B.**

- A attributes the area increase to the wrong motion. The aft extension exposes more lifting surface.
- B connects the track motion to the area increase and the downward deflection to the change in wing curvature.
- C confuses span with chord. The flap moves aft, not out toward the tip, and its deflection does change camber.

## 2. Why ground spoilers help the brakes

**Draft ID:** `PD-CFI-SECCTRL-GROUND-SPOILERS` · PHAK p. 6-10

During a classroom discussion about a spoiler-equipped airplane, a learner says, “The spoilers help slow it down by adding drag, but the wheel brakes have the same grip either way.” In the same runway conditions and at the same speed, what effect is the learner missing?

A. The spoilers shift weight forward without changing how much load the tires carry in total.

B. The spoilers increase drag, which raises the available tire braking force without increasing wheel load.

C. The spoilers reduce wing lift, so the tires carry more load and can provide more braking force.

**Answer: C.**

- A misses the change in the total load supported by the wheels as the wing produces less lift.
- B describes extra aerodynamic drag but not the reason more tire braking force can be available.
- C explains that less lift means more wheel loading at the same airplane weight. That increases available traction, though actual braking also depends on the surface and system.

## 3. Explain an antiservo tab

**Draft ID:** `PD-CFI-SECCTRL-ANTISERVO` · PHAK p. 6-11, Figure 6-21

During a ground demonstration, the trailing edge of a stabilator moves up, and the linked tab deflects up relative to the stabilator. What is the purpose of that tab motion?

A. It opposes the stabilator’s deflection aerodynamically, reducing pitch-control sensitivity.

B. It assists the stabilator’s deflection aerodynamically, reducing the force needed to move it.

C. It moves the stabilator through airflow while the pilot’s control moves only the tab.

**Answer: A.**

- A describes the antiservo action. Same-direction deflection provides aerodynamic resistance to the stabilator’s movement rather than assisting it.
- B describes the assist associated with a balance tab, which moves opposite the primary surface.
- C describes a servo-tab arrangement, not a stabilator already moving with the control in this example.

## Review notes

- Searched all 70 CFI items at main commit `fdf5af21a4ef1055dacce1e5e76b65ccd0664a29`, plus Private and Commercial comparison tracks. Existing CFI questions cover flap effects on stall speed and staged reconfiguration, not Fowler geometry, spoiler wheel loading, or antiservo linkage.
- Checked the chord/span distinction, wheel load versus airplane weight, and tab motion relative to the stabilator, not the fuselage. Answer positions are B, C, A. All three scenarios stand alone.
- Difficulty is editorial, not calibrated from learner data.
