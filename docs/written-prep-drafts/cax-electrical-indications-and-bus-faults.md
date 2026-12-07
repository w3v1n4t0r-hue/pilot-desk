# Commercial Pilot Airplane: electrical indications and bus faults

**Status:** Three original PilotDesk questions for review. Fictional training scenarios only, not instructions for managing a real electrical fault. No FAA endorsement or claim of exam-equivalent difficulty.

**Coverage:** Checked all 67 active Commercial prompts. None test these electrical-indication or electrical-distribution concepts. The first two map to CA.I.G.K1f (Electrical); the third maps to CA.I.G.K2 (system abnormalities). The CAX matrix lists FAA-CT-8080-1E, but no test-supplement figures are required to answer the items.

**Sources:** [Commercial Airplane ACS, Task G](https://www.faa.gov/training_testing/testing/acs/commercial_airplane_acs_7.pdf#page=14) · [PHAK Chapter 7, Aircraft Systems](https://www.faa.gov/regulationspolicies/handbooksmanuals/aviation/phak/chapter-7-aircraft-systems) · [FAA test matrix, CAX](https://www.faa.gov/training_testing/testing/testing_matrix#page=7) · [FAA testing supplements](https://www.faa.gov/training_testing/testing/supplements)

## PD-DRAFT-CAX-ELEC-01 · Applied · CA.I.G.K1f

In a simulator, avionics and lighting continue working after a load change. A center-zero ammeter that measures net current at the battery settles at −8 A. What can you conclude from this indication alone?

A. The alternator has stopped producing all output.
B. The battery is supplying a net 8 A to the electrical system.
C. The entire electrical system is drawing 8 A from all sources combined.

**Answer: B.**

- A: There could still be some alternator output. The gauge does not measure it directly.
- B: Negative battery current means current is leaving the battery. An 8 A discharge can supply a shortfall even if the alternator is still contributing.
- C: The gauge measures battery contribution, not the combined load served by the battery and alternator.

Reference: PHAK Chapter 7, Electrical System, Fig. 7-35.

## PD-DRAFT-CAX-ELEC-02 · Applied · CA.I.G.K1f

A training airplane has a 60 A alternator. Its loadmeter shows the percentage of rated alternator output in use. The indication rises from 50% to 75% when a simulated accessory is selected. By approximately how much did the indicated alternator output increase?

A. 15 A
B. 25 A
C. 45 A

**Answer: A.**

- A: Output went from 30 A to 45 A, an increase of 15 A.
- B: The reading rose by 25 percentage points, not 25 amperes. Multiply 0.25 by the 60 A rating.
- C: 45 A is the indicated output after the change, not the increase.

Reference: PHAK Chapter 7, Electrical System, Fig. 7-35.

## PD-DRAFT-CAX-ELEC-03 · Applied · CA.I.G.K2

On a fictional training schematic, the main bus powers a single-feed avionics bus through a feeder breaker. Two radios on that avionics bus have separate branch breakers and no alternate power feeds. A light fed by the main bus stays on, but both radios go dark. Which single open breaker could explain all three observations?

A. The branch breaker for Radio 1.
B. The main-bus supply breaker, upstream of both the light and the avionics feeder.
C. The feeder breaker between the main bus and the avionics bus.

**Answer: C.**

- A: The radio branches are independent. Opening Radio 1’s breaker alone would not remove Radio 2’s power.
- B: This would also cut power to the main-bus light, which stayed on.
- C: An open feeder interrupts both downstream radio paths while leaving the powered main bus and its light unaffected.

Reference: PHAK Chapter 7, Electrical System, Fig. 7-34. Training schematic described in the question, not the diagram of a specific aircraft.

## Review notes

1. Coverage and references: checked the active Commercial bank for semantic overlap. Confirmed the ACS distinguishes electrical knowledge from fault interpretation, and the handbook distinguishes battery current from alternator load.
2. Reasoning: independently calculated 45 − 30 = 15 A and 0.25 × 60 = 15 A. Checked each allowed open-circuit candidate against all three observed loads.
3. Wording and scoring: specified where the first meter measures, defined what the percentage represents, and ruled out alternate feeds for the schematic. Checked unique IDs, one defensible answer per item, correct-choice rationale, and answer keys B/A/C. Difficulty labels are editorial estimates, not learner-calibrated.
