import { useState, useEffect, useCallback } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import {
  Form, Input, Button, Card, Steps, Select, InputNumber,
  Checkbox, Row, Col, Alert, Result, App, Typography,
} from "antd";
import {
  UserOutlined, MailOutlined, PhoneOutlined,
  HomeOutlined, BookOutlined, SolutionOutlined, BankOutlined, LockOutlined,
  ArrowLeftOutlined, ArrowRightOutlined, CheckCircleOutlined, CopyOutlined,
} from "@ant-design/icons";
import { registrationAPI } from "../../api/registration";
import { programsAPI } from "../../api/programs";
import { coursesAPI } from "../../api/courses";

const CONSENT_POLICY_VERSION = "2026.04";

const DEGREE_LEVELS = [
  { value: "diploma", label: "Diploma" },
  { value: "bachelors", label: "Bachelor's" },
  { value: "masters", label: "Master's" },
  { value: "phd", label: "PhD" },
  { value: "other", label: "Other" },
];

function apiErrorMessage(err, fallback) {
  const apiErr = err.response?.data?.error;
  const fieldError = apiErr?.details ? Object.values(apiErr.details).flat()[0] : null;
  return fieldError || apiErr?.message || fallback;
}

export default function RegisterPage() {
  const [currentStep, setCurrentStep] = useState(0);
  const [step1Data, setStep1Data] = useState(null);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [studentId, setStudentId] = useState(null);
  const [programName, setProgramName] = useState(null);
  const [searchParams] = useSearchParams();
  const [step1Form] = Form.useForm();
  const [detailsForm] = Form.useForm();
  const navigate = useNavigate();
  const { message } = App.useApp();

  // OTP ownership-verification gate (shown between Step 1 and Step 2 only when
  // Step 1 finds an existing identity that already has a registration)
  const [requiresVerification, setRequiresVerification] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [verificationToken, setVerificationToken] = useState("");

  // Dynamic batch-type / program state
  const [batchTypes, setBatchTypes] = useState([]);
  const [selectedBatchType, setSelectedBatchType] = useState(null);
  const [programs, setPrograms] = useState([]);
  const [programsLoading, setProgramsLoading] = useState(false);
  const [selectedProgramSlug, setSelectedProgramSlug] = useState(null);

  // Known from Step 1's response, drives whether Step 2 asks for a password
  const [requiresPasswordSetup, setRequiresPasswordSetup] = useState(false);

  const programSlug = searchParams.get("program");
  const presetBatchType = searchParams.get("batchType");

  const selectedProgram = programs.find((p) => p.slug === selectedProgramSlug) || null;
  const requiresFeeStep = !!selectedProgram && Number(selectedProgram.price) > 0;

  useEffect(() => {
    programsAPI.batchTypes().then((res) => {
      setBatchTypes(res.data?.data || res.data || []);
    }).catch(() => {});
  }, []);

  // Arriving from a program's own page: preselect its batch type + program.
  // Tracked in state (not just the form field) so the batch-type resolver
  // below re-runs correctly regardless of whether batchTypes or this fetch
  // resolves first.
  const [presetBatchTypeCode, setPresetBatchTypeCode] = useState(presetBatchType || null);

  useEffect(() => {
    if (programSlug) {
      coursesAPI.detail(programSlug).then((res) => {
        const data = res.data?.data || res.data;
        setProgramName(data?.name);
        if (data?.batch_type) {
          detailsForm.setFieldValue("batch_type_code", data.batch_type);
          detailsForm.setFieldValue("program_slug", programSlug);
          setSelectedProgramSlug(programSlug);
          setPresetBatchTypeCode(data.batch_type);
        }
      }).catch(() => {});
    } else if (presetBatchType) {
      detailsForm.setFieldValue("batch_type_code", presetBatchType);
    }
  }, [programSlug, presetBatchType, detailsForm]);

  // Fetch a batch type's programs for display, without touching any
  // already-selected program (shared by the user-driven change below and by
  // resolving a ?program=slug preselect, which must not clobber it).
  const loadProgramsForBatchType = useCallback((bt) => {
    setPrograms([]);
    if (bt?.requires_program) {
      setProgramsLoading(true);
      coursesAPI.list({ batch_type: bt.code }).then((res) => {
        const results = res.data?.data?.results || res.data?.results || res.data?.data || res.data || [];
        setPrograms(Array.isArray(results) ? results : []);
      }).catch(() => setPrograms([])).finally(() => setProgramsLoading(false));
    }
  }, []);

  // User explicitly picked a different batch type: reset any program selection.
  const onBatchTypeChange = useCallback((code) => {
    const bt = batchTypes.find((b) => b.code === code) || null;
    setSelectedBatchType(bt);
    detailsForm.setFieldValue("program_slug", undefined);
    setSelectedProgramSlug(null);
    loadProgramsForBatchType(bt);
  }, [batchTypes, detailsForm, loadProgramsForBatchType]);

  // Resolve the preselected batch type once both the batch-type list and any
  // ?program=slug preselect have arrived — re-runs on either dependency, so
  // it works regardless of which one resolves first. Only sets
  // selectedBatchType + loads its programs — must NOT reset
  // program_slug/selectedProgramSlug, since a ?program=slug preselect may
  // already have set them.
  useEffect(() => {
    const code = presetBatchTypeCode || detailsForm.getFieldValue("batch_type_code");
    if (code && batchTypes.length && !selectedBatchType) {
      const bt = batchTypes.find((b) => b.code === code) || null;
      setSelectedBatchType(bt);
      loadProgramsForBatchType(bt);
    }
  }, [batchTypes, presetBatchTypeCode, selectedBatchType, detailsForm, loadProgramsForBatchType]);

  const handleStep1 = async (values) => {
    setLoading(true);
    try {
      const res = await registrationAPI.step1(values);
      const data = res.data?.data || res.data;
      setStep1Data(values);
      setRequiresPasswordSetup(data.requires_password_setup);
      if (data.requires_verification) {
        setRequiresVerification(true);
        await registrationAPI.requestOtp(values.email);
        setOtpSent(true);
      } else {
        setCurrentStep(1);
      }
    } catch (err) {
      message.error(apiErrorMessage(err, "Registration failed. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (values) => {
    setLoading(true);
    try {
      const res = await registrationAPI.verifyOtp({ email: step1Data.email, otp_code: values.otp_code });
      const data = res.data?.data || res.data;
      setVerificationToken(data.verification_token);
      setRequiresVerification(false);
      setCurrentStep(1);
    } catch (err) {
      message.error(apiErrorMessage(err, "Invalid or expired code. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    try {
      await registrationAPI.requestOtp(step1Data.email);
      message.success("A new code has been sent.");
    } catch (err) {
      message.error(apiErrorMessage(err, "Could not resend the code."));
    }
  };

  const handleDetailsSubmit = async (values) => {
    setLoading(true);
    try {
      const step2Payload = {
        email: step1Data.email,
        verification_token: verificationToken,
        dob: values.dob,
        parent_phone: values.parent_phone,
        city: values.city,
        college: values.college,
        branch: values.branch,
        degree_level: values.degree_level,
        graduation_year: values.graduation_year,
        current_year: values.current_year,
        batch_type_code: values.batch_type_code,
        program_slug: values.program_slug || "",
        why_join: values.why_join,
        terms_agreed: values.terms_agreed,
      };
      const step2Res = await registrationAPI.step2(step2Payload);
      const step2Data = step2Res.data?.data || step2Res.data;

      const step3Payload = {
        registration_id: step2Data.registration_id,
        email: step1Data.email,
        total_amount: requiresFeeStep ? values.total_amount : 0,
        registration_fee_paying: requiresFeeStep ? values.registration_fee_paying : 0,
        consent_policy_version: CONSENT_POLICY_VERSION,
      };
      if (requiresPasswordSetup) {
        step3Payload.password = values.password;
        step3Payload.confirm_password = values.confirm_password;
      }
      const step3Res = await registrationAPI.step3(step3Payload);
      const step3Data = step3Res.data?.data || step3Res.data;
      setStudentId(step3Data.student_id);
      setDone(true);
    } catch (err) {
      message.error(apiErrorMessage(err, "Could not complete your registration. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  const copyStudentId = () => {
    if (studentId) {
      navigator.clipboard?.writeText(studentId);
      message.success("Student ID copied");
    }
  };

  // Success screen
  if (done) {
    return (
      <div style={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "80vh", padding: 24 }}>
        <Card style={{ width: "100%", maxWidth: 600, textAlign: "center" }}>
          <Result
            status="success"
            title="Registration Complete!"
            subTitle={
              programName
                ? `You've registered for ${programName}. We'll be in touch soon.`
                : "Your registration has been submitted. We'll be in touch soon."
            }
          />
          <div
            style={{
              background: "#f0fdfa", border: "1px solid #99f6e4", borderRadius: 10,
              padding: 16, marginBottom: 16,
            }}
          >
            <div style={{ fontSize: 13, color: "#0f766e", marginBottom: 4 }}>Your Student ID</div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
              <Typography.Text strong style={{ fontSize: 22, fontFamily: "monospace" }}>
                {studentId}
              </Typography.Text>
              <Button type="text" icon={<CopyOutlined />} onClick={copyStudentId} />
            </div>
          </div>
          <div style={{ display: "flex", gap: 12, justifyContent: "center" }}>
            <Button type="primary" onClick={() => navigate("/signin")}>
              Sign In
            </Button>
            <Button onClick={() => navigate("/programs")}>
              Browse Programs
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div style={{ background: "#f8fafc", minHeight: "100vh" }}>
      <section
        style={{
          background: "linear-gradient(135deg, #0c1222, #0a2540)",
          padding: "40px 24px",
          textAlign: "center",
          color: "white",
        }}
      >
        <h1 style={{ fontSize: "clamp(24px, 5vw, 36px)", fontWeight: 800, marginBottom: 8 }}>
          {programName ? `Register for ${programName}` : "Register"}
        </h1>
        <p style={{ fontSize: 16, color: "rgba(255,255,255,0.7)", maxWidth: 500, margin: "0 auto" }}>
          Join Algonex — complete the form below to create your student profile.
        </p>
      </section>

      <div style={{ maxWidth: 640, margin: "0 auto", padding: "32px 24px" }}>
        <Steps
          current={currentStep}
          items={[
            { title: "Basic Info" },
            { title: "Profile Details" },
            { title: "Done" },
          ]}
          style={{ marginBottom: 32 }}
        />

        {/* Step 1: Personal details, or its OTP ownership-verification gate */}
        {currentStep === 0 && requiresVerification && (
          <Card style={{ borderRadius: 12 }}>
            <h2 style={{ fontSize: 20, fontWeight: 600, marginBottom: 4 }}>Verify it's you</h2>
            <p style={{ color: "#666", marginBottom: 24 }}>
              We found an existing Algonex profile for {step1Data?.email}. Enter the code we just sent to
              continue registering for another program under your existing Student ID.
            </p>
            <Form layout="vertical" onFinish={handleVerifyOtp} size="large">
              <Form.Item
                name="otp_code"
                label="Verification Code"
                rules={[{ required: true, message: "Please enter the 6-digit code" }]}
              >
                <Input maxLength={6} placeholder="123456" />
              </Form.Item>
              <Form.Item>
                <Button type="primary" htmlType="submit" block loading={loading}>
                  Verify & Continue
                </Button>
              </Form.Item>
            </Form>
            <div style={{ textAlign: "center" }}>
              {otpSent && <Button type="link" onClick={handleResendOtp}>Resend code</Button>}
            </div>
          </Card>
        )}

        {currentStep === 0 && !requiresVerification && (
          <Card style={{ borderRadius: 12 }}>
            <h2 style={{ fontSize: 20, fontWeight: 600, marginBottom: 4 }}>Basic Information</h2>
            <p style={{ color: "#666", marginBottom: 24 }}>Tell us who you are</p>

            <Form
              form={step1Form}
              layout="vertical"
              onFinish={handleStep1}
              size="large"
              initialValues={step1Data || {}}
            >
              <Row gutter={16}>
                <Col xs={24} sm={12}>
                  <Form.Item
                    name="first_name"
                    label="First Name"
                    rules={[{ required: true, message: "Please enter your first name" }]}
                  >
                    <Input prefix={<UserOutlined />} placeholder="First name" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item
                    name="last_name"
                    label="Last Name"
                    rules={[{ required: true, message: "Please enter your last name" }]}
                  >
                    <Input prefix={<UserOutlined />} placeholder="Last name" />
                  </Form.Item>
                </Col>
              </Row>

              <Form.Item
                name="email"
                label="Email"
                rules={[
                  { required: true, message: "Please enter your email" },
                  { type: "email", message: "Please enter a valid email" },
                ]}
              >
                <Input prefix={<MailOutlined />} placeholder="you@example.com" />
              </Form.Item>

              <Form.Item
                name="phone"
                label="Phone Number"
                rules={[{ required: true, message: "Please enter your phone number" }]}
              >
                <Input prefix={<PhoneOutlined />} placeholder="+91 98765 43210" />
              </Form.Item>

              <Form.Item>
                <Button type="primary" htmlType="submit" block loading={loading}>
                  Continue <ArrowRightOutlined />
                </Button>
              </Form.Item>
            </Form>

            <div style={{ textAlign: "center", marginTop: 8 }}>
              Already have an account? <Link to="/signin">Sign in</Link>
            </div>
          </Card>
        )}

        {/* Step 2: Profile Details — academic + program/batch + (dynamic) fee + password */}
        {currentStep === 1 && (
          <Card style={{ borderRadius: 12 }}>
            <h2 style={{ fontSize: 20, fontWeight: 600, marginBottom: 4 }}>Profile Details</h2>
            <p style={{ color: "#666", marginBottom: 24 }}>Help us match you with the right program</p>

            <Form form={detailsForm} layout="vertical" onFinish={handleDetailsSubmit} size="large">
              <div style={{ marginBottom: 8 }}>
                <h3 style={{ fontSize: 16, fontWeight: 600, color: "#2c3e50", marginBottom: 16, display: "flex", alignItems: "center", gap: 8 }}>
                  <HomeOutlined style={{ color: "#00B4D8" }} /> Personal
                </h3>
              </div>
              <Row gutter={16}>
                <Col xs={24} sm={12}>
                  <Form.Item name="dob" label="Date of Birth" rules={[{ required: true, message: "Please enter your date of birth" }]}>
                    <Input type="date" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item name="parent_phone" label="Parent/Guardian Contact" rules={[{ required: true, message: "Please enter a parent/guardian contact number" }]}>
                    <Input prefix={<PhoneOutlined />} placeholder="+91 98765 43210" />
                  </Form.Item>
                </Col>
              </Row>
              <Form.Item name="city" label="Location" rules={[{ required: true, message: "Please enter your city/location" }]}>
                <Input placeholder="Bangalore" />
              </Form.Item>

              <div style={{ marginBottom: 8, marginTop: 16 }}>
                <h3 style={{ fontSize: 16, fontWeight: 600, color: "#2c3e50", marginBottom: 16, display: "flex", alignItems: "center", gap: 8 }}>
                  <BookOutlined style={{ color: "#00B4D8" }} /> Education
                </h3>
              </div>
              <Form.Item name="college" label="College / Institution" rules={[{ required: true, message: "Please enter your college" }]}>
                <Input placeholder="Indian Institute of Technology" />
              </Form.Item>
              <Row gutter={16}>
                <Col xs={24} sm={12}>
                  <Form.Item name="branch" label="Department / Branch" rules={[{ required: true, message: "Please enter your branch" }]}>
                    <Input placeholder="Computer Science" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item name="current_year" label="Current Academic Year / Passed Out" rules={[{ required: true, message: "Please select your current year" }]}>
                    <Input placeholder="e.g. 3rd Year or Passed Out" />
                  </Form.Item>
                </Col>
              </Row>
              <Row gutter={16}>
                <Col xs={24} sm={12}>
                  <Form.Item name="degree_level" label="Degree Level">
                    <Select placeholder="Select degree" options={DEGREE_LEVELS} allowClear />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item name="graduation_year" label="Graduation Year">
                    <InputNumber placeholder="2027" min={2000} max={2035} style={{ width: "100%" }} />
                  </Form.Item>
                </Col>
              </Row>

              <div style={{ marginBottom: 8, marginTop: 16 }}>
                <h3 style={{ fontSize: 16, fontWeight: 600, color: "#2c3e50", marginBottom: 16, display: "flex", alignItems: "center", gap: 8 }}>
                  <SolutionOutlined style={{ color: "#00B4D8" }} /> Program & Batch
                </h3>
              </div>
              {programName && (
                <Alert type="success" showIcon message={`Registering for: ${programName}`} style={{ marginBottom: 16 }} />
              )}
              <Form.Item
                name="batch_type_code"
                label="Registration Type"
                rules={[{ required: true, message: "Please select a registration type" }]}
              >
                <Select
                  placeholder="Select registration type"
                  onChange={onBatchTypeChange}
                  options={batchTypes.map((bt) => ({ value: bt.code, label: bt.display_name }))}
                />
              </Form.Item>
              {selectedBatchType?.requires_program && (
                <Form.Item
                  name="program_slug"
                  label="Program / Batch"
                  rules={[{ required: true, message: "Please select a program" }]}
                >
                  <Select
                    placeholder="Select a program"
                    loading={programsLoading}
                    onChange={setSelectedProgramSlug}
                    options={programs.map((p) => ({ value: p.slug, label: p.name }))}
                  />
                </Form.Item>
              )}
              <Form.Item
                name="why_join"
                label="Why do you want to join ALGONEX? What are you expecting to learn, build or achieve through this program?"
                rules={[{ required: true, message: "Please tell us why you want to join" }]}
              >
                <Input.TextArea rows={3} placeholder="Tell us about your goals..." />
              </Form.Item>

              {requiresFeeStep && (
                <>
                  <div style={{ marginBottom: 8, marginTop: 16 }}>
                    <h3 style={{ fontSize: 16, fontWeight: 600, color: "#2c3e50", marginBottom: 16, display: "flex", alignItems: "center", gap: 8 }}>
                      <BankOutlined style={{ color: "#00B4D8" }} /> Registration Fee
                    </h3>
                  </div>
                  <Form.Item
                    name="total_amount"
                    label="Total Amount (agreed with Algonex)"
                    rules={[{ required: true, message: "Please enter the total amount" }]}
                  >
                    <InputNumber min={0} precision={2} style={{ width: "100%" }} prefix="₹" />
                  </Form.Item>
                  <Form.Item
                    name="registration_fee_paying"
                    label="Registration Fee Paying Now"
                    dependencies={["total_amount"]}
                    rules={[
                      { required: true, message: "Please enter the amount you're paying now" },
                      ({ getFieldValue }) => ({
                        validator(_, value) {
                          const total = getFieldValue("total_amount");
                          if (value == null || total == null || value <= total) return Promise.resolve();
                          return Promise.reject("Cannot exceed the total amount");
                        },
                      }),
                    ]}
                  >
                    <InputNumber min={0} precision={2} style={{ width: "100%" }} prefix="₹" />
                  </Form.Item>
                </>
              )}

              {requiresPasswordSetup && (
                <>
                  <div style={{ marginBottom: 8, marginTop: 16 }}>
                    <h3 style={{ fontSize: 16, fontWeight: 600, color: "#2c3e50", marginBottom: 16, display: "flex", alignItems: "center", gap: 8 }}>
                      <LockOutlined style={{ color: "#00B4D8" }} /> Set Up Your Password
                    </h3>
                  </div>
                  <Form.Item
                    name="password"
                    label="Password"
                    rules={[
                      { required: true, message: "Please enter a password" },
                      { min: 8, message: "Password must be at least 8 characters" },
                    ]}
                  >
                    <Input.Password prefix={<LockOutlined />} placeholder="At least 8 characters" />
                  </Form.Item>
                  <Form.Item
                    name="confirm_password"
                    label="Confirm Password"
                    dependencies={["password"]}
                    rules={[
                      { required: true, message: "Please confirm your password" },
                      ({ getFieldValue }) => ({
                        validator(_, value) {
                          if (!value || getFieldValue("password") === value) return Promise.resolve();
                          return Promise.reject("Passwords do not match");
                        },
                      }),
                    ]}
                  >
                    <Input.Password prefix={<LockOutlined />} placeholder="Re-enter your password" />
                  </Form.Item>
                </>
              )}

              <Form.Item
                name="terms_agreed"
                valuePropName="checked"
                rules={[{ validator: (_, v) => (v ? Promise.resolve() : Promise.reject("You must agree to the terms")) }]}
              >
                <Checkbox>
                  I agree to the <Link to="/terms" target="_blank">Terms of Service</Link> and{" "}
                  <Link to="/privacy" target="_blank">Privacy Policy</Link>
                </Checkbox>
              </Form.Item>

              <Form.Item>
                <div style={{ display: "flex", gap: 12 }}>
                  <Button onClick={() => setCurrentStep(0)} style={{ flex: "0 0 auto" }}>
                    <ArrowLeftOutlined /> Back
                  </Button>
                  <Button type="primary" htmlType="submit" block loading={loading}>
                    Complete Registration <CheckCircleOutlined />
                  </Button>
                </div>
              </Form.Item>
            </Form>
          </Card>
        )}
      </div>
    </div>
  );
}
