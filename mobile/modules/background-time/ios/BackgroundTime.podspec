Pod::Spec.new do |s|
  s.name           = 'BackgroundTime'
  s.version        = '1.0.0'
  s.summary        = 'The seconds iOS gives an app that was put away'
  s.homepage       = 'https://github.com/neyron357-boop/MyGarage-'
  s.license        = 'MIT'
  s.author         = 'MyGarage'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
