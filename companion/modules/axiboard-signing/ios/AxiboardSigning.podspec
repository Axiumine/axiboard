Pod::Spec.new do |s|
  s.name           = 'AxiboardSigning'
  s.version        = '1.0.0'
  s.summary        = 'The key a phone signs a yes to the screen of a Mac with'
  s.description    = 'Makes a key in the Secure Enclave for each computer, and signs with it after Face ID or Touch ID.'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
