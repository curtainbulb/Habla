# Release checklist

- [ ] CI is green, including Chromium, Firefox, and WebKit.
- [ ] Axe, keyboard, screen-reader, contrast, and reduced-motion checks pass.
- [ ] Real-device speech tests cover Chrome Android, Safari iOS/macOS, Edge,
  and Firefox desktop; attach the model performance measurements.
- [ ] Offline review, backup export/import, and update activation are checked.
- [ ] Migration fixtures pass from the previous released schema.
- [ ] Native-speaker reviews and attribution are recorded for every promoted
  pattern, dialect example, and prompt few-shot.
- [ ] Dependency audit and license inventory are clean.
- [ ] Security reporting is configured for the published repository.
- [ ] Version, changelog, deployment preview, rollback path, and hosted headers
  are checked before tagging.
