require 'json'
pkg = JSON.parse(File.read(File.join(__dir__, 'package.json')))

Pod::Spec.new do |s|
  s.name         = 'lucida-analytics-react-native'
  s.version      = pkg['version']
  s.summary      = 'Lucida analytics native module for React Native (session replay wireframes, queue cipher, install attribution)'
  s.license      = pkg['license']
  s.homepage     = pkg['homepage']
  s.authors      = 'Lucida'
  s.platforms    = { :ios => '15.0', :tvos => '15.1' } # the bundled Lucida iOS SDK needs 15
  s.source       = { :git => 'https://github.com/lucidaanalytics/lucida-js.git', :tag => "v#{s.version}" }
  # No sources on tvOS: NativeModules.LucidaReplay is absent there (no replay, queue cipher or install attribution).
  s.ios.source_files = 'ios/*.{h,m,mm,swift}', 'ios/vendor/Lucida/**/*.swift' # the Lucida iOS SDK is bundled at pack time (scripts/vendor-native.mjs)
  s.ios.frameworks = 'Network', 'Security', 'WebKit', 'MapKit', 'SwiftUI', 'WatchConnectivity'
  s.ios.weak_frameworks = 'AdServices'
  s.swift_version = '5.9'
  s.dependency 'React-Core'
end
