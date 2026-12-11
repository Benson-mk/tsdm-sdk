# Does Android finishing before Windows change the request signature?

For TSDM Client `v1.67.0`, Android and Windows use the same release build number (`188`) and the same configured signing secret. Given the same secret value, both derive the same build key. Neither the platform nor the time the CI job finishes enters that derivation. [Release version](https://github.com/Carinoasd/tsdm_client/blob/b071aa4ec93502458f0988ff2a5febff811a62e7/pubspec.yaml#L8) · [Build-key inputs](https://github.com/Carinoasd/tsdm_client/blob/b071aa4ec93502458f0988ff2a5febff811a62e7/scripts/ci_tsdmapp_sign.dart#L8-L15) · [Android workflow](https://github.com/Carinoasd/tsdm_client/blob/b071aa4ec93502458f0988ff2a5febff811a62e7/.github/workflows/release_build.yml#L180-L188) · [Windows workflow](https://github.com/Carinoasd/tsdm_client/blob/b071aa4ec93502458f0988ff2a5febff811a62e7/.github/workflows/release_build.yml#L267-L274)

The two CI jobs actually finished several minutes apart on December 11, 2026. All times below are Hong Kong time (UTC+8).

| Platform | “Request signing key” step finished | Release job finished |
| --- | --- | --- |
| [Windows job](https://github.com/Carinoasd/tsdm_client/actions/runs/48690124385/job/149663153133) | 09:35:02 | 09:42:40 |
| [Android job](https://github.com/Carinoasd/tsdm_client/actions/runs/48690124385/job/149663153127) | 09:38:49 | 09:47:21 |

At request time, two clients with the same build key and build number produce the same `X-Tsdmapp-Sign` when their signers use the same Unix second. If one uses the next second, the header changes, even on the same device. The client can adjust its clock using time reported by the forum, so two requests sent together can still use different seconds. [Request-time clock read](https://github.com/Carinoasd/tsdm_client/blob/b071aa4ec93502458f0988ff2a5febff811a62e7/lib/shared/providers/net_client_provider/request_sign.dart#L179) · [Fixed-time signature test](https://github.com/Carinoasd/tsdm_client/blob/b071aa4ec93502458f0988ff2a5febff811a62e7/test/regression/test_1449_request_sign_test.dart#L126-L132) · [Clock adjustment test](https://github.com/Carinoasd/tsdm_client/blob/b071aa4ec93502458f0988ff2a5febff811a62e7/test/regression/test_1449_request_sign_test.dart#L195-L215)

The job times above are recorded measurements. The cross-platform header comparison is a prediction from the tagged source and its tests. Comparing headers captured from the two distributed apps would be a separate measurement.
